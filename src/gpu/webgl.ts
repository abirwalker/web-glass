import type { Stat } from '../adapt.ts';
import type { Picture } from '../picture.ts';
import { captures, mipRect, type Region } from './captures.ts';
import { GLASS_WORDS, SHAPE_WORDS } from './glass-list.ts';
import * as shaders from './glsl.ts';
import { MASK_WORDS, SHAPE_INST_WORDS, type PaintList } from './paint-list.ts';
import { plan } from './plan.ts';
import { reorder } from './records.ts';
import { Renderer, type Backdrop, type FrameOptions } from './renderer.ts';
import { TextAtlas } from './text-atlas.ts';

const MAX_PROBES = 512;
const units = { backdrop: 0, glasses: 1, gshapes: 2, masks: 3, shapes: 4, glyphs: 5, image: 6, probes: 7 };

type GL = WebGL2RenderingContext;

function program(gl: GL, vertex: string, fragment: string) {
  const p = gl.createProgram();
  try {
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type);
      if (!shader) throw new Error('Unable to allocate a shader.');
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(p, shader);
      gl.deleteShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'Shader compilation failed.');
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'Program link failed.');
  } catch (error) {
    gl.deleteProgram(p);
    throw error;
  }
  gl.useProgram(p);
  const location = (name: string) => gl.getUniformLocation(p, name);
  for (const [name, unit] of Object.entries(units)) gl.uniform1i(location(name), unit);
  return { p, size: location('size'), first: location('first'), ppp: location('ppp'), light: location('lightDir'), maxLevel: location('maxLevel'), level: location('level') };
}

function texture(gl: GL, unit: number, nearest = false) {
  const tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, nearest ? gl.NEAREST : gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, nearest ? gl.NEAREST : gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

// Integer textures keep packed indices intact. A float upload may flush their bits to zero.
class Records {
  readonly texture: WebGLTexture;
  private capacity = 0;
  private readonly gl: GL;
  private readonly unit: number;
  private readonly width: number;

  constructor(gl: GL, unit: number, words: number) {
    this.gl = gl;
    this.unit = unit;
    this.width = words / 4;
    this.texture = texture(gl, unit, true);
  }

  write(data: Float32Array, limit: number) {
    const { gl, width } = this;
    const count = data.length / (width * 4);
    if (count > limit) throw new RangeError('Paint list exceeds WebGL texture height.');
    gl.activeTexture(gl.TEXTURE0 + this.unit);
    if (count > this.capacity || !this.capacity) {
      this.capacity = Math.min(limit, Math.max(8, count * 2));
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32UI, width, this.capacity, 0, gl.RGBA_INTEGER, gl.UNSIGNED_INT, null);
    }
    if (count) {
      const bits = new Uint32Array(data.buffer, data.byteOffset, data.length);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, count, gl.RGBA_INTEGER, gl.UNSIGNED_INT, bits);
    }
  }
}

export class WebGLRenderer {
  readonly text = new TextAtlas();
  onMeasured: (() => void) | null = null;
  private readonly gl: GL;
  private readonly limit: number;
  private readonly glass;
  private readonly shape;
  private readonly down;
  private readonly present;
  private readonly stats;
  private readonly glasses: Records;
  private readonly gshapes: Records;
  private readonly shapes: Records;
  private readonly masks: Records;
  private readonly orderedGlass = { data: new Float32Array(0) };
  private readonly orderedShapes = { data: new Float32Array(0) };
  private readonly scratch: WebGLTexture;
  private scratchWidth = 0;
  private scratchHeight = 0;
  private captureTarget?: WebGLFramebuffer;
  private captured?: WebGLTexture;
  private cachedRegions: Region[] = [];
  private captureWidth = 0;
  private captureHeight = 0;
  private readonly frame: WebGLTexture;
  private readonly scene: WebGLTexture;
  private readonly atlas: WebGLTexture;
  private readonly blank: WebGLTexture;
  private readonly target: WebGLFramebuffer;
  private readonly probes: WebGLTexture;
  private readonly results: WebGLTexture;
  private readonly pending: { buffer: WebGLBuffer; sync: WebGLSync; keys: number[] }[] = [];
  private readonly pictures = new Map<Picture, { texture: WebGLTexture; version: number; width: number; height: number; used: number }>();
  private measured: Stat[] = [];
  private frameCount = 0;
  private glassPasses = 0;
  private width = 0;
  private height = 0;
  private levels = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private destroyed = false;

  private readonly overlay: boolean;

  constructor(canvas: HTMLCanvasElement, overlay = false) {
    this.overlay = overlay;
    const gl = canvas.getContext('webgl2', { alpha: overlay, premultipliedAlpha: true, antialias: false, depth: false });
    if (!gl) throw new Error('Unable to create a WebGL2 context.');
    this.gl = gl;
    this.limit = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    gl.disable(gl.DITHER);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.glass = program(gl, shaders.glassVertex, shaders.glassFragment);
    this.shape = program(gl, shaders.shapeVertex, shaders.shapeFragment);
    this.down = program(gl, shaders.screen, shaders.down);
    this.present = program(gl, shaders.screen, overlay ? shaders.overlay : shaders.present);
    this.stats = program(gl, shaders.screen, shaders.stats);
    this.target = gl.createFramebuffer();
    this.glasses = new Records(gl, units.glasses, GLASS_WORDS);
    this.gshapes = new Records(gl, units.gshapes, SHAPE_WORDS);
    this.shapes = new Records(gl, units.shapes, SHAPE_INST_WORDS);
    this.masks = new Records(gl, units.masks, MASK_WORDS);
    this.atlas = texture(gl, units.glyphs);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, this.text.size, this.text.size);
    this.blank = texture(gl, units.image);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1, 1);
    this.probes = texture(gl, units.probes, true);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, MAX_PROBES, 1);
    this.results = texture(gl, 0, true);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, MAX_PROBES, 1);
    this.scratch = texture(gl, 0);
    this.frame = texture(gl, 0);
    this.scene = texture(gl, 0);
  }

  passes() { return this.glassPasses; }

  takeStats(): Stat[] {
    const result = this.measured;
    this.measured = [];
    return result;
  }

  private attach(tex: WebGLTexture) {
    const gl = this.gl;
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  }

  // Keep the sampled level separate from the attachment to avoid a texture feedback loop.
  private blur(tex: WebGLTexture, width: number, height: number, levels: number, regions?: Region[]) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    const w = Math.max(1, width >> 1);
    const h = Math.max(1, height >> 1);
    if (this.scratchWidth < w || this.scratchHeight < h) {
      this.scratchWidth = Math.max(this.scratchWidth, w);
      this.scratchHeight = Math.max(this.scratchHeight, h);
      gl.bindTexture(gl.TEXTURE_2D, this.scratch);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, this.scratchWidth, this.scratchHeight, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
    this.attach(this.scratch);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, levels - 1);
    gl.useProgram(this.down.p);
    if (regions) gl.enable(gl.SCISSOR_TEST);
    for (let level = 1; level < levels; level++) {
      gl.uniform1i(this.down.level, level - 1);
      const w = Math.max(1, width >> level), h = Math.max(1, height >> level);
      gl.viewport(0, 0, w, h);
      if (regions) {
        for (const region of regions) {
          const [x, y, right, bottom] = mipRect(region, level);
          gl.scissor(x, y, right - x, bottom - y);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          gl.copyTexSubImage2D(gl.TEXTURE_2D, level, x, y, x, y, right - x, bottom - y);
        }
      } else {
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.copyTexSubImage2D(gl.TEXTURE_2D, level, 0, 0, 0, 0, w, h);
      }
    }
    if (regions) gl.disable(gl.SCISSOR_TEST);
  }

  private picture(picture: Picture) {
    const { gl } = this;
    const { width, height, version } = picture;
    let entry = this.pictures.get(picture);
    if (!entry) {
      entry = { texture: texture(gl, 0), width, height, version: -1, used: 0 };
      this.pictures.set(picture, entry);
    }
    if (entry.version !== version || entry.width !== width || entry.height !== height) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, entry.texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, picture.source);
      const levels = 1 + Math.floor(Math.log2(Math.max(width, height)));
      for (let i = 1; i < levels; i++) {
        gl.texImage2D(gl.TEXTURE_2D, i, gl.RGBA8, Math.max(1, width >> i), Math.max(1, height >> i), 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      }
      this.blur(entry.texture, width, height, levels);
      Object.assign(entry, { version, width, height });
    }
    entry.used = this.frameCount;
    return entry.texture;
  }

  /** Copy during the producer's draw tick, before its WebGL drawing buffer can be cleared.
   * Pass null to render to reuse this snapshot, scaled to the output canvas. */
  capture(source: HTMLCanvasElement | OffscreenCanvas) {
    const { gl } = this;
    if (this.destroyed) throw new Error('Renderer already destroyed.');
    if (!source.width || !source.height || Math.max(source.width, source.height) > this.limit) {
      throw new RangeError('Invalid backdrop dimensions.');
    }
    this.cachedRegions = [];
    this.captured ??= texture(gl, 0);
    this.captureTarget ??= gl.createFramebuffer();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.captured);
    if (source.width !== this.captureWidth || source.height !== this.captureHeight) {
      this.captureWidth = source.width;
      this.captureHeight = source.height;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, source.width, source.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.captureTarget);
      gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.captured, 0);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    }
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
  }

  private coversCapture(regions: Region[]) {
    return regions.every(([x, y, right, bottom]) => this.cachedRegions.some(r =>
      x >= r[0] && y >= r[1] && right <= r[2] && bottom <= r[3]));
  }

  render(backdrop: Backdrop | null, paint: PaintList, options: FrameOptions) {
    if (this.destroyed) throw new Error('Renderer already destroyed.');
    const { gl } = this;
    const { width, height } = gl.canvas;
    if (!width || !height || gl.isContextLost()) return;
    if (Math.max(width, height) > this.limit) throw new RangeError('Canvas exceeds WebGL texture size.');
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target);
    gl.activeTexture(gl.TEXTURE0);
    if (this.width !== width || this.height !== height) {
      this.cachedRegions = [];
      this.width = width;
      this.height = height;
      this.levels = Math.min(6, 1 + Math.floor(Math.log2(Math.max(width, height))));
      gl.bindTexture(gl.TEXTURE_2D, this.scene);
      for (let i = 0; i < this.levels; i++) {
        gl.texImage2D(gl.TEXTURE_2D, i, gl.RGBA8, Math.max(1, width >> i), Math.max(1, height >> i), 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      }
      gl.bindTexture(gl.TEXTURE_2D, this.frame);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
    const p = plan({ commands: paint.commands(), shapes: paint.shapes(), glasses: paint.glass.glasses(), glassShapes: paint.glass.shapes() }, width, height);
    const overlays = this.overlay ? captures(p, paint.glass.glasses(), width, height, options.ppp) : null;
    const background = this.overlay ? this.scene : this.frame;
    gl.bindTexture(gl.TEXTURE_2D, background);
    if (backdrop !== null) {
      this.cachedRegions = [];
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, backdrop);
    } else if (!this.captureTarget) {
      throw new Error('Call capture before rendering a cached backdrop.');
    } else if (!overlays || !this.coversCapture(overlays)) {
      this.cachedRegions = [];
      this.attach(background);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.captureTarget);
      gl.enable(gl.SCISSOR_TEST);
      for (const [x, y, right, bottom] of overlays ?? [[0, 0, width, height] as Region]) {
        gl.scissor(x, y, right - x, bottom - y);
        gl.blitFramebuffer(0, 0, this.captureWidth, this.captureHeight, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.LINEAR);
      }
      gl.disable(gl.SCISSOR_TEST);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.target);
    }
    this.glasses.write(reorder(paint.glass.glasses(), p.glassOrder, GLASS_WORDS, this.orderedGlass), this.limit);
    this.gshapes.write(paint.glass.shapes(), this.limit);
    this.shapes.write(reorder(paint.shapes(), p.shapeOrder, SHAPE_INST_WORDS, this.orderedShapes), this.limit);
    this.masks.write(paint.masks(), this.limit);
    gl.activeTexture(gl.TEXTURE0 + units.glyphs);
    this.text.uploadWebGL(gl);
    const pictures = paint.pictures().map(pic => this.picture(pic));
    const probes = new Map(paint.probes().map(probe => [probe.glass, probe]));
    const keys: number[] = [];
    this.glassPasses = 0;
    for (const program of [this.glass, this.shape, this.stats, this.present]) {
      gl.useProgram(program.p);
      gl.uniform2f(program.size, width, height);
    }
    gl.useProgram(this.glass.p);
    gl.uniform2f(this.glass.light, ...(options.light ?? [0, -1] as const));
    gl.uniform1f(this.glass.ppp, options.ppp);
    gl.uniform1i(this.glass.maxLevel, this.levels - 1);
    this.attach(this.frame);
    if (this.overlay) gl.clear(gl.COLOR_BUFFER_BIT);
    for (const pass of p.passes) {
      if (pass.hasGlass) {
        this.glassPasses++;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.scene);
        if (!this.overlay || (this.glassPasses === 1 && !this.cachedRegions.length)) {
          const regions = overlays ?? captures(p, paint.glass.glasses(), width, height, options.ppp, pass);
          if (!this.overlay) {
            for (const [x, y, right, bottom] of regions) {
              gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, x, y, x, y, right - x, bottom - y);
            }
          }
          this.blur(this.scene, width, height, this.levels, regions);
          if (overlays && backdrop === null) this.cachedRegions = regions;
        }
        if (probes.size && this.pending.length < 3) {
          const first = keys.length;
          const rects: number[] = [];
          for (const run of pass.runs) {
            if (!run.glass) continue;
            for (let i = run.start; i < run.start + run.count && keys.length < MAX_PROBES; i++) {
              const probe = probes.get(p.glassOrder[i]!);
              if (probe) {
                keys.push(probe.key);
                rects.push(...probe.rect);
              }
            }
          }
          if (keys.length > first) {
            gl.activeTexture(gl.TEXTURE0 + units.probes);
            gl.texSubImage2D(gl.TEXTURE_2D, 0, first, 0, keys.length - first, 1, gl.RGBA, gl.FLOAT, new Float32Array(rects));
            this.attach(this.results);
            gl.viewport(first, 0, keys.length - first, 1);
            gl.useProgram(this.stats.p);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
          }
        }
        this.attach(this.frame);
      }
      gl.viewport(0, 0, width, height);
      gl.enable(gl.BLEND);
      for (const run of pass.runs) {
        const program = run.glass ? this.glass : this.shape;
        gl.useProgram(program.p);
        gl.uniform1i(program.first, run.start);
        if (!run.glass) {
          gl.activeTexture(gl.TEXTURE0 + units.image);
          gl.bindTexture(gl.TEXTURE_2D, pictures[run.picture] ?? this.blank);
        }
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, run.count);
      }
      gl.disable(gl.BLEND);
    }
    if (keys.length) this.readStats(keys);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.frame);
    gl.useProgram(this.present.p);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.frameCount++;
    for (const [picture, entry] of this.pictures) {
      if (this.frameCount - entry.used <= 120) continue;
      gl.deleteTexture(entry.texture);
      this.pictures.delete(picture);
    }
  }

  private readStats(keys: number[]) {
    const gl = this.gl;
    this.attach(this.results);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, keys.length * 4, gl.STREAM_READ);
    gl.readPixels(0, 0, keys.length, 1, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!sync) return gl.deleteBuffer(buffer);
    gl.flush();
    this.pending.push({ buffer, sync, keys });
    if (!this.timer) this.timer = setTimeout(this.poll, 4);
  }

  private poll = () => {
    const gl = this.gl;
    const before = this.measured.length;
    while (this.pending.length) {
      const { buffer, sync, keys } = this.pending[0]!;
      const status = gl.clientWaitSync(sync, 0, 0);
      if (status === gl.TIMEOUT_EXPIRED) break;
      if (status !== gl.WAIT_FAILED) {
        const data = new Uint8Array(keys.length * 4);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
        gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, data);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        const value = (i: number) => (data[i]! * 256 + data[i + 2]!) / 65535;
        keys.forEach((key, i) => this.measured.push([key, value(i * 4), value(i * 4 + 1)]));
      }
      gl.deleteSync(sync);
      gl.deleteBuffer(buffer);
      this.pending.shift();
    }
    this.timer = this.pending.length ? setTimeout(this.poll, 4) : undefined;
    if (before !== this.measured.length) this.onMeasured?.();
  };

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    clearTimeout(this.timer);
    const gl = this.gl;
    gl.useProgram(null);
    for (const { sync, buffer } of this.pending) {
      gl.deleteSync(sync);
      gl.deleteBuffer(buffer);
    }
    this.pending.length = 0;
    for (const p of [this.glass, this.shape, this.down, this.present, this.stats]) gl.deleteProgram(p.p);
    gl.deleteFramebuffer(this.target);
    if (this.captureTarget) gl.deleteFramebuffer(this.captureTarget);
    if (this.captured) gl.deleteTexture(this.captured);
    for (const tex of [this.scratch, this.scene, this.frame, this.atlas, this.blank, this.probes, this.results,
      this.glasses.texture, this.shapes.texture, this.gshapes.texture, this.masks.texture]) gl.deleteTexture(tex);
    for (const entry of this.pictures.values()) gl.deleteTexture(entry.texture);
    this.pictures.clear();
  }
}

/** Prefer WebGPU, including on hosts that expose an adapter but cannot open a device. */
export async function createRenderer(canvas: HTMLCanvasElement, backend: 'auto' | 'webgpu' | 'webgl2' = 'auto', overlay = false) {
  if (backend === 'webgl2') return new WebGLRenderer(canvas, overlay);
  if (backend === 'webgpu') return Renderer.create(canvas, overlay);
  try {
    return await Renderer.create(canvas, overlay);
  } catch (gpuError) {
    try {
      return new WebGLRenderer(canvas, overlay);
    } catch (glError) {
      throw new AggregateError([gpuError, glError], 'Could not initialize WebGPU or WebGL2.');
    }
  }
}
