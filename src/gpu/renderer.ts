/**
 * A WebGPU renderer for glass over a backdrop, after rust-glass's (gpu/mod.rs). The backdrop goes
 * into a scene texture and a copy of it into the frame. The glass is planned into passes; before
 * each pass the blur shader halves the scene into a mip chain, and the glass shader draws that
 * pass into the frame, reading the chain for its bend and blur. Between passes the frame is
 * copied back into the scene, so later glass refracts the glass below it. The frame then goes to
 * the screen with a dither.
 *
 * Not ported yet: shapes, text and images drawn by the framework itself, masks, captures of only
 * the region behind each pass (the whole frame is copied), damage tracking, half resolution
 * insides and automatic quality.
 */
import { BLUR_WGSL, COMMON_WGSL, GLASS_WGSL } from './shaders.ts';
import { GLASS_WORDS, SHAPE_WORDS, type GlassList } from './glass-list.ts';
import { plan } from './plan.ts';

// rust-glass's chain depth: the glass shader reads levels 0 to 5.
const MIPS = 6;
// Globals: size, texture size, light, time, ppp and quality, padded to 16 bytes.
const GLOBALS_BYTES = 48;
// One empty mask; the shader skips mask 0, but a storage binding cannot be empty.
const MASK_BYTES = 64;
const SCENE_FORMAT: GPUTextureFormat = 'rgba8unorm';

// The flag values from the WebGPU spec. TypeScript's DOM library types the flags but does not declare these globals.
const BUFFER = { COPY_DST: 0x8, UNIFORM: 0x40, STORAGE: 0x80 } as const;
const STAGE = { VERTEX: 0x1, FRAGMENT: 0x2 } as const;
const TEXTURE = { COPY_SRC: 0x1, COPY_DST: 0x2, TEXTURE_BINDING: 0x4, RENDER_ATTACHMENT: 0x10 } as const;

/** What the renderer draws behind the glass: anything WebGPU can copy from, such as a canvas or a video. */
export type Backdrop = GPUCopyExternalImageSource;

export interface FrameOptions {
  /** Unit vector pointing towards the light. rust-glass's default is straight up. */
  light?: [number, number];
  /** Seconds, for effects that move. */
  time?: number;
  /** Physical pixels per point. */
  ppp: number;
}

export class Renderer {
  /** The GPU device, for listening to its errors and loss. */
  readonly device: GPUDevice;
  private readonly context: GPUCanvasContext;
  private readonly sampler: GPUSampler;
  private readonly globals: GPUBuffer;
  private readonly masks: GPUBuffer;
  private glassBuffer: GPUBuffer;
  private shapeBuffer: GPUBuffer;
  private readonly textureLayout: GPUBindGroupLayout;
  private readonly glassLayout: GPUBindGroupLayout;
  private readonly downPipeline: GPURenderPipeline;
  private readonly presentPipeline: GPURenderPipeline;
  private readonly glassPipeline: GPURenderPipeline;
  private scene: GPUTexture | null = null;
  private frameTexture: GPUTexture | null = null;
  private frameView: GPUTextureView | null = null;
  private frameGroup: GPUBindGroup | null = null;
  private ordered = new Float32Array(0);
  private passCount = 0;
  private levels: GPUTextureView[] = [];
  private levelGroups: GPUBindGroup[] = [];
  private backdropGroup: GPUBindGroup | null = null;
  private glassGroup: GPUBindGroup | null = null;

  /** Asks the browser for a GPU and sets up `canvas` for it. Throws where WebGPU is missing. */
  static async create(canvas: HTMLCanvasElement): Promise<Renderer> {
    if (!navigator.gpu) throw new Error('This browser has no WebGPU.');
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw new Error('WebGPU found no GPU to use.');
    const device = await adapter.requestDevice();
    const context = canvas.getContext('webgpu') as GPUCanvasContext | null;
    if (!context) throw new Error('The canvas has no WebGPU context.');
    return new Renderer(device, context);
  }

  constructor(device: GPUDevice, context: GPUCanvasContext) {
    this.device = device;
    this.context = context;
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format, alphaMode: 'opaque' });

    this.sampler = device.createSampler({
      magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge',
    });
    this.globals = device.createBuffer({ size: GLOBALS_BYTES, usage: BUFFER.UNIFORM | BUFFER.COPY_DST });
    this.masks = device.createBuffer({ size: MASK_BYTES, usage: BUFFER.STORAGE });
    this.glassBuffer = this.storage(GLASS_WORDS * 4 * 16);
    this.shapeBuffer = this.storage(SHAPE_WORDS * 4 * 16);

    this.textureLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: STAGE.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 1, visibility: STAGE.FRAGMENT, sampler: { type: 'filtering' } },
      ],
    });
    const both = STAGE.VERTEX | STAGE.FRAGMENT;
    this.glassLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: both, buffer: { type: 'uniform' } },
        { binding: 1, visibility: both, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: both, sampler: { type: 'filtering' } },
        { binding: 3, visibility: both, buffer: { type: 'read-only-storage' } },
        { binding: 4, visibility: both, buffer: { type: 'read-only-storage' } },
      ],
    });
    const backdropLayout = device.createBindGroupLayout({
      entries: [{ binding: 0, visibility: STAGE.FRAGMENT, texture: { sampleType: 'float' } }],
    });

    const blur = device.createShaderModule({ label: 'blur', code: BLUR_WGSL });
    const glass = device.createShaderModule({ label: 'glass', code: COMMON_WGSL + GLASS_WGSL });
    const blurLayout = device.createPipelineLayout({ bindGroupLayouts: [this.textureLayout] });
    this.downPipeline = device.createRenderPipeline({
      label: 'downsample', layout: blurLayout,
      vertex: { module: blur, entryPoint: 'vs' },
      fragment: { module: blur, entryPoint: 'fs', targets: [{ format: SCENE_FORMAT }] },
    });
    this.presentPipeline = device.createRenderPipeline({
      label: 'present', layout: blurLayout,
      vertex: { module: blur, entryPoint: 'vs' },
      fragment: { module: blur, entryPoint: 'present', targets: [{ format }] },
    });
    // The glass shader writes premultiplied color.
    const over: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' };
    this.glassPipeline = device.createRenderPipeline({
      label: 'glass', layout: device.createPipelineLayout({ bindGroupLayouts: [this.glassLayout, backdropLayout] }),
      vertex: { module: glass, entryPoint: 'vs' },
      fragment: { module: glass, entryPoint: 'fs', targets: [{ format: SCENE_FORMAT, blend: { color: over, alpha: over } }] },
      primitive: { topology: 'triangle-strip' },
    });
  }

  /** Draws `backdrop` with `list` over it. The canvas must already have its pixel size. */
  render(backdrop: Backdrop, list: GlassList, options: FrameOptions) {
    const { device } = this;
    const canvas = this.context.canvas;
    const width = canvas.width;
    const height = canvas.height;
    if (!width || !height) return;
    this.ensureScene(width, height);
    const scene = this.scene!;

    const [lx, ly] = options.light ?? [0, -1];
    device.queue.writeBuffer(this.globals, 0, new Float32Array([width, height, width, height, lx, ly, options.time ?? 0, options.ppp, 0, 0, 0, 0]));
    device.queue.copyExternalImageToTexture({ source: backdrop }, { texture: scene, mipLevel: 0 }, [width, height]);
    const passes = plan(list.glasses(), list.shapes(), list.glassCount, width, height);
    this.passCount = passes.passes.length;
    this.upload(list, passes.order);

    const encoder = device.createCommandEncoder();
    const frame = { texture: this.frameTexture! };
    const level0 = { texture: scene, mipLevel: 0 };
    encoder.copyTextureToTexture(level0, frame, [width, height]);
    passes.passes.forEach((p, i) => {
      if (i > 0) encoder.copyTextureToTexture(frame, level0, [width, height]);
      // Each level is the one above it halved with a tent filter, as rust-glass's chain is.
      for (let level = 1; level < scene.mipLevelCount; level++) {
        const down = encoder.beginRenderPass({
          colorAttachments: [{ view: this.levels[level]!, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }],
        });
        down.setPipeline(this.downPipeline);
        down.setBindGroup(0, this.levelGroups[level - 1]!);
        down.draw(3);
        down.end();
      }
      const draw = encoder.beginRenderPass({ colorAttachments: [{ view: this.frameView!, loadOp: 'load', storeOp: 'store' }] });
      draw.setPipeline(this.glassPipeline);
      draw.setBindGroup(0, this.glassGroup!);
      draw.setBindGroup(1, this.backdropGroup!);
      draw.draw(4, p.count, 0, p.start);
      draw.end();
    });
    const present = encoder.beginRenderPass({
      colorAttachments: [{ view: this.context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }],
    });
    present.setPipeline(this.presentPipeline);
    present.setBindGroup(0, this.frameGroup!);
    present.draw(3);
    present.end();
    device.queue.submit([encoder.finish()]);
  }

  /** Passes the last frame drew its glass in. Each pass after the first copies the frame back and blurs it again. */
  passes(): number {
    return this.passCount;
  }

  destroy() {
    this.scene?.destroy();
    this.frameTexture?.destroy();
    this.globals.destroy();
    this.masks.destroy();
    this.glassBuffer.destroy();
    this.shapeBuffer.destroy();
    this.device.destroy();
  }

  private storage(size: number): GPUBuffer {
    return this.device.createBuffer({ size, usage: BUFFER.STORAGE | BUFFER.COPY_DST });
  }

  // The glass in draw order, so each pass draws one run of instances.
  private upload(list: GlassList, order: readonly number[]) {
    const all = list.glasses();
    if (this.ordered.length < order.length * GLASS_WORDS) this.ordered = new Float32Array(order.length * GLASS_WORDS * 2);
    order.forEach((index, at) => this.ordered.set(all.subarray(index * GLASS_WORDS, (index + 1) * GLASS_WORDS), at * GLASS_WORDS));
    const glasses = this.ordered.subarray(0, order.length * GLASS_WORDS);
    const shapes = list.shapes();
    let regroup = !this.glassGroup;
    if (glasses.byteLength > this.glassBuffer.size) {
      this.glassBuffer.destroy();
      this.glassBuffer = this.storage(glasses.byteLength * 2);
      regroup = true;
    }
    if (shapes.byteLength > this.shapeBuffer.size) {
      this.shapeBuffer.destroy();
      this.shapeBuffer = this.storage(shapes.byteLength * 2);
      regroup = true;
    }
    if (glasses.byteLength) this.device.queue.writeBuffer(this.glassBuffer, 0, glasses);
    if (shapes.byteLength) this.device.queue.writeBuffer(this.shapeBuffer, 0, shapes);
    if (regroup) {
      this.glassGroup = this.device.createBindGroup({
        layout: this.glassLayout,
        entries: [
          { binding: 0, resource: { buffer: this.globals } },
          { binding: 1, resource: { buffer: this.masks } },
          { binding: 2, resource: this.sampler },
          { binding: 3, resource: { buffer: this.glassBuffer } },
          { binding: 4, resource: { buffer: this.shapeBuffer } },
        ],
      });
    }
  }

  private ensureScene(width: number, height: number) {
    if (this.scene && this.scene.width === width && this.scene.height === height) return;
    this.scene?.destroy();
    const mips = Math.min(MIPS, Math.floor(Math.log2(Math.max(width, height))) + 1);
    const scene = this.device.createTexture({
      label: 'scene', size: [width, height], format: SCENE_FORMAT, mipLevelCount: mips,
      usage: TEXTURE.TEXTURE_BINDING | TEXTURE.RENDER_ATTACHMENT | TEXTURE.COPY_SRC | TEXTURE.COPY_DST,
    });
    this.scene = scene;
    this.levels = Array.from({ length: mips }, (_, level) => scene.createView({ baseMipLevel: level, mipLevelCount: 1 }));
    this.levelGroups = this.levels.map(view => this.device.createBindGroup({
      layout: this.textureLayout, entries: [{ binding: 0, resource: view }, { binding: 1, resource: this.sampler }],
    }));
    this.backdropGroup = this.device.createBindGroup({
      layout: this.glassPipeline.getBindGroupLayout(1), entries: [{ binding: 0, resource: scene.createView() }],
    });
    this.frameTexture?.destroy();
    this.frameTexture = this.device.createTexture({
      label: 'frame', size: [width, height], format: SCENE_FORMAT,
      usage: TEXTURE.TEXTURE_BINDING | TEXTURE.RENDER_ATTACHMENT | TEXTURE.COPY_SRC | TEXTURE.COPY_DST,
    });
    this.frameView = this.frameTexture.createView();
    this.frameGroup = this.device.createBindGroup({
      layout: this.textureLayout, entries: [{ binding: 0, resource: this.frameView }, { binding: 1, resource: this.sampler }],
    });
  }
}
