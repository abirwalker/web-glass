/**
 * A WebGPU renderer for shapes and glass over a backdrop, after rust-glass's (gpu/mod.rs). The
 * backdrop image goes into a scene texture and a copy of it into the frame. The paint list is
 * planned into passes and each pass draws into the frame, shapes with the shape shader and glass
 * with the glass shader. Before a pass with glass, the frame is copied back into the scene if
 * anything was drawn since, and the blur shader halves the scene into a mip chain, so the glass
 * refracts everything below it. The frame then goes to the screen with a dither.
 *
 * Text comes from {@link TextAtlas}, rasterized by the browser.
 *
 * Glass with a {@link Glass.statKey} has the backdrop behind it measured; {@link Renderer.takeStats}
 * hands the results out a frame or two later.
 *
 * Not ported yet: sprites, captures of only the region behind each pass (the whole
 * frame is copied), damage tracking, half resolution insides and automatic quality.
 */
import { captures, envelope, mipRect, type Region } from './captures.ts';
import { GLASS_WORDS, SHAPE_WORDS } from './glass-list.ts';
import { MASK_WORDS, SHAPE_INST_WORDS, type PaintList } from './paint-list.ts';
import { reorder } from './records.ts';
import { plan, type Plan } from './plan.ts';
import { BLUR_WGSL, COMMON_WGSL, GLASS_WGSL, SHAPE_WGSL, STATS_WGSL } from './shaders.ts';
import type { Stat } from '../adapt.ts';
import type { Picture } from '../picture.ts';
import { TextAtlas } from './text-atlas.ts';

// rust-glass's chain depth: the glass shader reads levels 0 to 5.
const MIPS = 6;
// Globals: size, texture size, light, time, ppp and quality, padded to 16 bytes.
const GLOBALS_BYTES = 48;
// A frame without masks still binds one; the shaders never read it, as mask 0 is none.
const NO_MASKS = new Float32Array(MASK_WORDS);
const SCENE_FORMAT: GPUTextureFormat = 'rgba8unorm';

// The flag values from the WebGPU spec. TypeScript's DOM library types the flags but does not declare these globals.
const BUFFER = { MAP_READ: 0x1, COPY_SRC: 0x4, COPY_DST: 0x8, UNIFORM: 0x40, STORAGE: 0x80 } as const;
const STAGE = { VERTEX: 0x1, FRAGMENT: 0x2, COMPUTE: 0x4 } as const;
const MAP_MODE_READ = 0x1;
// Measured glass elements per frame, and passes that measure; rust-glass has the same limits.
const MAX_PROBES = 512;
const MAX_PASSES = 64;
// Dynamic uniform offsets must be multiples of 256.
const INFO_STRIDE = 256;
// Readbacks in flight: a measurement arrives a frame or two after it is made.
const READBACKS = 3;
// A picture not drawn for this many frames leaves the GPU. Frames are drawn only when something changes, so this is not time.
const PICTURE_FRAMES = 120;
const TEXTURE = { COPY_SRC: 0x1, COPY_DST: 0x2, TEXTURE_BINDING: 0x4, RENDER_ATTACHMENT: 0x10 } as const;

/** What the renderer draws behind everything: anything WebGPU can copy from, such as a canvas or a video. */
export type Backdrop = GPUCopyExternalImageSource;

export interface FrameOptions {
  /** Unit vector pointing towards the light. rust-glass's default is straight up. */
  light?: [number, number];
  /** Seconds, for effects that move. */
  time?: number;
  /** Physical pixels per point. */
  ppp: number;
}

/** A storage buffer that grows to fit what is written into it. */
class Storage {
  buffer: GPUBuffer;
  private readonly device: GPUDevice;
  constructor(device: GPUDevice, size: number) {
    this.device = device;
    this.buffer = device.createBuffer({ size, usage: BUFFER.STORAGE | BUFFER.COPY_DST });
  }
  /** Writes `data` and returns `true` when the buffer had to be replaced. */
  write(data: Float32Array): boolean {
    let replaced = false;
    if (data.byteLength > this.buffer.size) {
      this.buffer.destroy();
      this.buffer = this.device.createBuffer({ size: data.byteLength * 2, usage: BUFFER.STORAGE | BUFFER.COPY_DST });
      replaced = true;
    }
    if (data.byteLength) this.device.queue.writeBuffer(this.buffer, 0, data);
    return replaced;
  }
}

export class Renderer {
  /** The GPU device, for listening to its errors and loss. */
  readonly device: GPUDevice;
  private readonly context: GPUCanvasContext;
  private readonly sampler: GPUSampler;
  private readonly globals: GPUBuffer;
  private readonly masks: Storage;
  /** Measures and rasterizes text. Set it as a paint list's {@link PaintList.glyphs}. */
  readonly text = new TextAtlas();
  private readonly atlas: GPUTexture;
  private readonly glasses: Storage;
  private readonly glassShapes: Storage;
  private readonly shapes: Storage;
  private readonly textureLayout: GPUBindGroupLayout;
  private readonly glassLayout: GPUBindGroupLayout;
  private readonly shapeLayout: GPUBindGroupLayout;
  private readonly downPipeline: GPURenderPipeline;
  private readonly presentPipeline: GPURenderPipeline | null;
  private readonly glassPipeline: GPURenderPipeline;
  private readonly shapePipeline: GPURenderPipeline;
  // Sprites are not ported yet, and shapes without a picture sample nothing; both still need a texture bound.
  private readonly blank: GPUTexture;
  private readonly atlasGroup: GPUBindGroup;
  private readonly imageGroup: GPUBindGroup;
  private readonly imageLayout: GPUBindGroupLayout;
  private readonly pictures = new Map<Picture, { texture: GPUTexture; group: GPUBindGroup; version: number; used: number }>();
  private frameCount = 0;
  private scene: GPUTexture | null = null;
  private frameTexture: GPUTexture | null = null;
  private frameView: GPUTextureView | null = null;
  private frameGroup: GPUBindGroup | null = null;
  private levels: GPUTextureView[] = [];
  private levelGroups: GPUBindGroup[] = [];
  private backdropGroup: GPUBindGroup | null = null;
  private glassGroup: GPUBindGroup | null = null;
  private shapeGroup: GPUBindGroup | null = null;
  private readonly orderedGlass = { data: new Float32Array(0) };
  private readonly orderedShapes = { data: new Float32Array(0) };
  private glassPasses = 0;
  private readonly statsPipeline: GPUComputePipeline;
  private readonly statsLayout: GPUBindGroupLayout;
  private readonly probes: GPUBuffer;
  private readonly stats: GPUBuffer;
  private readonly statsInfo: GPUBuffer;
  private statsGroup: GPUBindGroup | null = null;
  private readonly readbacks: { buffer: GPUBuffer; busy: boolean; keys: number[] }[];
  private measured: Stat[] = [];
  /** Called when measurements arrive, after the frame that took them. {@link runFrames} sets it. */
  onMeasured: (() => void) | null = null;

  /** Asks the browser for a GPU and sets up `canvas` for it. Throws where WebGPU is missing. */
  static async create(canvas: HTMLCanvasElement, overlay = false): Promise<Renderer> {
    if (!navigator.gpu) throw new Error('This browser has no WebGPU.');
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw new Error('WebGPU found no GPU to use.');
    const device = await adapter.requestDevice();
    const context = canvas.getContext('webgpu') as GPUCanvasContext | null;
    if (!context) {
      device.destroy();
      throw new Error('The canvas has no WebGPU context.');
    }
    return new Renderer(device, context, overlay);
  }

  private readonly overlay: boolean;

  constructor(device: GPUDevice, context: GPUCanvasContext, overlay = false) {
    this.overlay = overlay;
    this.device = device;
    this.context = context;
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format, alphaMode: overlay ? 'premultiplied' : 'opaque' });

    this.sampler = device.createSampler({
      magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge',
    });
    this.globals = device.createBuffer({ size: GLOBALS_BYTES, usage: BUFFER.UNIFORM | BUFFER.COPY_DST });
    this.masks = new Storage(device, MASK_WORDS * 4 * 8);
    this.glasses = new Storage(device, GLASS_WORDS * 4 * 16);
    this.glassShapes = new Storage(device, SHAPE_WORDS * 4 * 16);
    this.shapes = new Storage(device, SHAPE_INST_WORDS * 4 * 64);

    this.textureLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: STAGE.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 1, visibility: STAGE.FRAGMENT, sampler: { type: 'filtering' } },
      ],
    });
    const both = STAGE.VERTEX | STAGE.FRAGMENT;
    const common: GPUBindGroupLayoutEntry[] = [
      { binding: 0, visibility: both, buffer: { type: 'uniform' } },
      { binding: 1, visibility: both, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: both, sampler: { type: 'filtering' } },
      { binding: 3, visibility: both, buffer: { type: 'read-only-storage' } },
    ];
    this.glassLayout = device.createBindGroupLayout({
      entries: [...common, { binding: 4, visibility: both, buffer: { type: 'read-only-storage' } }],
    });
    this.shapeLayout = device.createBindGroupLayout({ entries: common });
    const oneTexture = device.createBindGroupLayout({
      entries: [{ binding: 0, visibility: STAGE.FRAGMENT, texture: { sampleType: 'float' } }],
    });
    const twoTextures = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: STAGE.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 1, visibility: STAGE.FRAGMENT, texture: { sampleType: 'float' } },
      ],
    });

    const blur = device.createShaderModule({ label: 'blur', code: BLUR_WGSL });
    const glass = device.createShaderModule({ label: 'glass', code: COMMON_WGSL + GLASS_WGSL });
    const shape = device.createShaderModule({ label: 'shape', code: COMMON_WGSL + SHAPE_WGSL });
    const blurLayout = device.createPipelineLayout({ bindGroupLayouts: [this.textureLayout] });
    this.downPipeline = device.createRenderPipeline({
      label: 'downsample', layout: blurLayout,
      vertex: { module: blur, entryPoint: 'vs' },
      fragment: { module: blur, entryPoint: 'fs', targets: [{ format: SCENE_FORMAT }] },
    });
    this.presentPipeline = overlay ? null : device.createRenderPipeline({
      label: 'present', layout: blurLayout,
      vertex: { module: blur, entryPoint: 'vs' },
      fragment: { module: blur, entryPoint: 'present', targets: [{ format }] },
    });
    // Both shaders write premultiplied color.
    const over: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' };
    const target: GPUColorTargetState = { format: overlay ? format : SCENE_FORMAT, blend: { color: over, alpha: over } };
    this.glassPipeline = device.createRenderPipeline({
      label: 'glass', layout: device.createPipelineLayout({ bindGroupLayouts: [this.glassLayout, oneTexture] }),
      vertex: { module: glass, entryPoint: 'vs' },
      fragment: { module: glass, entryPoint: 'fs', targets: [target] },
      primitive: { topology: 'triangle-strip' },
    });
    this.shapePipeline = device.createRenderPipeline({
      label: 'shape', layout: device.createPipelineLayout({ bindGroupLayouts: [this.shapeLayout, twoTextures, oneTexture] }),
      vertex: { module: shape, entryPoint: 'vs' },
      fragment: { module: shape, entryPoint: 'fs', targets: [target] },
      primitive: { topology: 'triangle-strip' },
    });

    this.blank = device.createTexture({ label: 'blank', size: [1, 1], format: 'rgba8unorm', usage: TEXTURE.TEXTURE_BINDING });
    const blankView = this.blank.createView();
    this.atlas = device.createTexture({
      label: 'glyphs', size: [this.text.size, this.text.size], format: 'rgba8unorm',
      usage: TEXTURE.TEXTURE_BINDING | TEXTURE.COPY_DST | TEXTURE.RENDER_ATTACHMENT,
    });
    this.atlasGroup = device.createBindGroup({
      layout: twoTextures, entries: [{ binding: 0, resource: this.atlas.createView() }, { binding: 1, resource: blankView }],
    });
    this.imageGroup = device.createBindGroup({ layout: oneTexture, entries: [{ binding: 0, resource: blankView }] });
    this.imageLayout = oneTexture;

    this.statsLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: STAGE.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: STAGE.COMPUTE, buffer: { type: 'storage' } },
        { binding: 2, visibility: STAGE.COMPUTE, texture: { sampleType: 'float' } },
        { binding: 3, visibility: STAGE.COMPUTE, sampler: { type: 'filtering' } },
        { binding: 4, visibility: STAGE.COMPUTE, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: 32 } },
      ],
    });
    this.statsPipeline = device.createComputePipeline({
      label: 'stats', layout: device.createPipelineLayout({ bindGroupLayouts: [this.statsLayout] }),
      compute: { module: device.createShaderModule({ label: 'stats', code: STATS_WGSL }), entryPoint: 'main' },
    });
    this.probes = device.createBuffer({ label: 'probes', size: MAX_PROBES * 16, usage: BUFFER.STORAGE | BUFFER.COPY_DST });
    this.stats = device.createBuffer({ label: 'stats', size: MAX_PROBES * 8, usage: BUFFER.STORAGE | BUFFER.COPY_SRC });
    this.statsInfo = device.createBuffer({ label: 'stats info', size: MAX_PASSES * INFO_STRIDE, usage: BUFFER.UNIFORM | BUFFER.COPY_DST });
    this.readbacks = Array.from({ length: READBACKS }, () => ({
      buffer: device.createBuffer({ label: 'stats readback', size: MAX_PROBES * 8, usage: BUFFER.MAP_READ | BUFFER.COPY_DST }),
      busy: false,
      keys: [],
    }));
  }

  /**
   * Measurements of the backdrop behind glass with a {@link Glass.statKey}, made in earlier frames
   * and not taken yet. Feed them to an {@link Adapter}.
   */
  takeStats(): Stat[] {
    const out = this.measured;
    this.measured = [];
    return out;
  }

  /** Draws `backdrop` with `paint` over it. The canvas must already have its pixel size. */
  render(backdrop: Backdrop, paint: PaintList, options: FrameOptions) {
    const { device } = this;
    const canvas = this.context.canvas;
    const width = canvas.width;
    const height = canvas.height;
    if (!width || !height) return;
    this.ensureScene(width, height);
    const scene = this.scene!;

    const [lx, ly] = options.light ?? [0, -1];
    device.queue.writeBuffer(this.globals, 0, new Float32Array([width, height, width, height, lx, ly, options.time ?? 0, options.ppp, 0, 0, 0, 0]));
    const p = plan({ commands: paint.commands(), shapes: paint.shapes(), glasses: paint.glass.glasses(), glassShapes: paint.glass.shapes() }, width, height);
    const overlays = this.overlay ? captures(p, paint.glass.glasses(), width, height, options.ppp) : null;
    if (!overlays || overlays.length) {
      const [x, y, right, bottom] = overlays ? envelope(overlays) : [0, 0, width, height] as const;
      const origin = { x, y };
      device.queue.copyExternalImageToTexture({ source: backdrop, origin }, { texture: scene, origin }, [right - x, bottom - y]);
    }
    this.glassPasses = p.passes.filter(x => x.hasGlass).length;
    this.upload(paint, p.glassOrder, p.shapeOrder);
    this.text.upload(device, this.atlas);
    const measure = this.measurePlan(paint, p.glassOrder, p.passes, width, height);

    const encoder = device.createCommandEncoder();
    const pictureGroups = paint.pictures().map(picture => this.picture(picture, encoder));
    const frame = { texture: this.frameTexture ?? this.context.getCurrentTexture() };
    const view = this.frameView ?? frame.texture.createView();
    const level0 = { texture: scene, mipLevel: 0 };
    if (this.overlay) {
      encoder.beginRenderPass({ colorAttachments: [{
        view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0],
      }] }).end();
    } else {
      encoder.copyTextureToTexture(level0, frame, [width, height]);
    }
    let overlayBlurred = false;
    for (const [passIndex, pass] of p.passes.entries()) {
      if (pass.hasGlass) {
        if (!overlayBlurred) {
          const regions = overlays ?? captures(p, paint.glass.glasses(), width, height, options.ppp, pass);
          if (!this.overlay && passIndex > 0) {
            for (const [x, y, right, bottom] of regions) {
              const origin = { x, y };
              encoder.copyTextureToTexture({ texture: frame.texture, origin }, { texture: scene, origin }, [right - x, bottom - y]);
            }
          }
          this.blurChain(encoder, regions);
          overlayBlurred = this.overlay;
        }
        // The backdrop of this pass, before its glass is drawn over it.
        const range = measure.ranges[passIndex];
        if (range && range.count > 0) {
          const c = encoder.beginComputePass();
          c.setPipeline(this.statsPipeline);
          c.setBindGroup(0, this.statsGroup!, [range.info * INFO_STRIDE]);
          c.dispatchWorkgroups(range.count);
          c.end();
        }
      }
      const draw = encoder.beginRenderPass({ colorAttachments: [{ view, loadOp: 'load', storeOp: 'store' }] });
      for (const run of pass.runs) {
        if (run.glass) {
          draw.setPipeline(this.glassPipeline);
          draw.setBindGroup(0, this.glassGroup!);
          draw.setBindGroup(1, this.backdropGroup!);
        } else {
          draw.setPipeline(this.shapePipeline);
          draw.setBindGroup(0, this.shapeGroup!);
          draw.setBindGroup(1, this.atlasGroup);
          draw.setBindGroup(2, run.picture >= 0 ? pictureGroups[run.picture]! : this.imageGroup);
        }
        draw.draw(4, run.count, 0, run.start);
      }
      draw.end();
    }
    if (this.presentPipeline) {
      const present = encoder.beginRenderPass({
        colorAttachments: [{ view: this.context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }],
      });
      present.setPipeline(this.presentPipeline);
      present.setBindGroup(0, this.frameGroup!);
      present.draw(3);
      present.end();
    }
    const slot = measure.keys.length ? this.readbacks.find(r => !r.busy) : undefined;
    if (slot) encoder.copyBufferToBuffer(this.stats, 0, slot.buffer, 0, measure.keys.length * 8);
    device.queue.submit([encoder.finish()]);
    this.frameCount++;
    for (const [picture, { texture, used }] of this.pictures) {
      if (this.frameCount - used <= PICTURE_FRAMES) continue;
      texture.destroy();
      this.pictures.delete(picture);
    }
    if (slot) this.readBack(slot, measure.keys);
  }

  private readBack(slot: { buffer: GPUBuffer; busy: boolean; keys: number[] }, keys: number[]) {
    slot.busy = true;
    slot.keys = keys;
    slot.buffer.mapAsync(MAP_MODE_READ, 0, keys.length * 8).then(() => {
      const v = new Float32Array(slot.buffer.getMappedRange(0, keys.length * 8));
      keys.forEach((key, i) => this.measured.push([key, v[i * 2]!, v[i * 2 + 1]!]));
      slot.buffer.unmap();
      slot.busy = false;
      this.onMeasured?.();
    }, () => {
      // The device was lost or destroyed; the measurement is simply skipped.
      slot.busy = false;
    });
  }

  // Which probes each pass measures, uploaded as one list with a range per pass.
  private measurePlan(
    paint: PaintList, glassOrder: readonly number[], passes: Plan['passes'], width: number, height: number,
  ): { keys: number[]; ranges: ({ info: number; count: number } | undefined)[] } {
    const probes = paint.probes();
    const keys: number[] = [];
    const ranges: ({ info: number; count: number } | undefined)[] = [];
    if (!probes.length) return { keys, ranges };
    const byGlass = new Map(probes.map(p => [p.glass, p]));
    const rects: number[] = [];
    const info = new ArrayBuffer(MAX_PASSES * INFO_STRIDE);
    let infos = 0;
    for (const pass of passes) {
      const first = keys.length;
      if (pass.hasGlass && infos < MAX_PASSES) {
        for (const run of pass.runs) {
          if (!run.glass) continue;
          for (let i = run.start; i < run.start + run.count && keys.length < MAX_PROBES; i++) {
            const probe = byGlass.get(glassOrder[i]!);
            if (!probe) continue;
            keys.push(probe.key);
            rects.push(...probe.rect);
          }
        }
      }
      if (keys.length === first) {
        ranges.push(undefined);
        continue;
      }
      new Float32Array(info, infos * INFO_STRIDE, 4).set([width, height, width, height]);
      new Uint32Array(info, infos * INFO_STRIDE + 16, 1)[0] = first;
      ranges.push({ info: infos++, count: keys.length - first });
    }
    if (keys.length) {
      this.device.queue.writeBuffer(this.probes, 0, new Float32Array(rects));
      this.device.queue.writeBuffer(this.statsInfo, 0, info, 0, infos * INFO_STRIDE);
    }
    return { keys, ranges };
  }

  // The picture's texture, uploaded with its mip chain when it is new or has changed.
  private picture(picture: Picture, encoder: GPUCommandEncoder): GPUBindGroup {
    let entry = this.pictures.get(picture);
    const { width, height } = picture;
    // A canvas or video can change size; its texture cannot.
    if (entry && (entry.texture.width !== width || entry.texture.height !== height)) {
      entry.texture.destroy();
      entry = undefined;
    }
    if (!entry) {
      const texture = this.device.createTexture({
        label: 'picture', size: [width, height], format: SCENE_FORMAT,
        mipLevelCount: Math.floor(Math.log2(Math.max(width, height))) + 1,
        usage: TEXTURE.TEXTURE_BINDING | TEXTURE.COPY_DST | TEXTURE.RENDER_ATTACHMENT,
      });
      entry = { texture, group: this.device.createBindGroup({ layout: this.imageLayout, entries: [{ binding: 0, resource: texture.createView() }] }), version: picture.version - 1, used: 0 };
      this.pictures.set(picture, entry);
    }
    if (entry.version !== picture.version) {
      this.device.queue.copyExternalImageToTexture({ source: picture.source }, { texture: entry.texture }, [width, height]);
      // Smaller copies for a picture drawn small, so it does not shimmer as it shrinks.
      for (let level = 1; level < entry.texture.mipLevelCount; level++) {
        const down = encoder.beginRenderPass({
          colorAttachments: [{ view: entry.texture.createView({ baseMipLevel: level, mipLevelCount: 1 }), loadOp: 'clear', storeOp: 'store' }],
        });
        down.setPipeline(this.downPipeline);
        down.setBindGroup(0, this.device.createBindGroup({
          layout: this.textureLayout,
          entries: [{ binding: 0, resource: entry.texture.createView({ baseMipLevel: level - 1, mipLevelCount: 1 }) }, { binding: 1, resource: this.sampler }],
        }));
        down.draw(3);
        down.end();
      }
      entry.version = picture.version;
    }
    entry.used = this.frameCount;
    return entry.group;
  }

  /** Passes with glass in the last frame. Each one after the first copies the frame back and blurs it again. */
  passes(): number {
    return this.glassPasses;
  }

  destroy() {
    for (const { texture } of this.pictures.values()) texture.destroy();
    this.pictures.clear();
    this.scene?.destroy();
    this.frameTexture?.destroy();
    this.blank.destroy();
    this.atlas.destroy();
    this.globals.destroy();
    this.masks.buffer.destroy();
    this.glasses.buffer.destroy();
    this.glassShapes.buffer.destroy();
    this.shapes.buffer.destroy();
    this.probes.destroy();
    this.stats.destroy();
    this.statsInfo.destroy();
    for (const r of this.readbacks) r.buffer.destroy();
    this.device.destroy();
  }

  // Each level is the one above it halved with a tent filter, as rust-glass's chain is.
  private blurChain(encoder: GPUCommandEncoder, regions: Region[]) {
    for (let level = 1; level < this.levels.length; level++) {
      const down = encoder.beginRenderPass({
        colorAttachments: [{ view: this.levels[level]!, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }],
      });
      down.setPipeline(this.downPipeline);
      down.setBindGroup(0, this.levelGroups[level - 1]!);
      for (const region of regions) {
        const [x, y, right, bottom] = mipRect(region, level);
        down.setScissorRect(x, y, right - x, bottom - y);
        down.draw(3);
      }
      down.end();
    }
  }

  // Everything in draw order, so each run of a pass is one range of instances.
  private upload(paint: PaintList, glassOrder: readonly number[], shapeOrder: readonly number[]) {
    const glassReplaced = this.glasses.write(reorder(paint.glass.glasses(), glassOrder, GLASS_WORDS, this.orderedGlass));
    const glassShapesReplaced = this.glassShapes.write(paint.glass.shapes());
    const shapesReplaced = this.shapes.write(reorder(paint.shapes(), shapeOrder, SHAPE_INST_WORDS, this.orderedShapes));
    const masks = paint.masks();
    const masksReplaced = this.masks.write(masks.length ? masks : NO_MASKS);
    const common = (buffer: GPUBuffer): GPUBindGroupEntry[] => [
      { binding: 0, resource: { buffer: this.globals } },
      { binding: 1, resource: { buffer: this.masks.buffer } },
      { binding: 2, resource: this.sampler },
      { binding: 3, resource: { buffer } },
    ];
    if (!this.glassGroup || glassReplaced || glassShapesReplaced || masksReplaced) {
      this.glassGroup = this.device.createBindGroup({
        layout: this.glassLayout,
        entries: [...common(this.glasses.buffer), { binding: 4, resource: { buffer: this.glassShapes.buffer } }],
      });
    }
    if (!this.shapeGroup || shapesReplaced || masksReplaced) {
      this.shapeGroup = this.device.createBindGroup({ layout: this.shapeLayout, entries: common(this.shapes.buffer) });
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
    this.statsGroup = this.device.createBindGroup({
      layout: this.statsLayout,
      entries: [
        { binding: 0, resource: { buffer: this.probes } },
        { binding: 1, resource: { buffer: this.stats } },
        { binding: 2, resource: scene.createView() },
        { binding: 3, resource: this.sampler },
        { binding: 4, resource: { buffer: this.statsInfo, size: 32 } },
      ],
    });
    if (this.overlay) return;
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
