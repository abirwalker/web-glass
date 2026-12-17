/**
 * A frame loop that draws only while something changes, so a still UI costs no frames: no CPU,
 * no GPU and no battery. It draws on input, while an animation runs, when a timer a control asked
 * for runs out (such as a caret's blink), and when the glass's measurements of what is behind it
 * change how it looks. Otherwise it sleeps.
 */
import type { Renderer } from '../gpu/renderer.ts';
import type { Context } from './context.ts';

export interface FrameLoop {
  /** Draws a frame soon, for a change the context cannot see, such as new data or a resized canvas. */
  wake(): void;
  /** Stops drawing. */
  stop(): void;
}

/**
 * Calls `frame` with the time in milliseconds, as `requestAnimationFrame` does, whenever a frame
 * is needed. `frame` runs the context's frame and renders it; an animation of the app's own, such
 * as a moving backdrop, asks for the next frame with `ctx.requestRepaint()`. The loop feeds
 * `renderer`'s measurements to the context's adapter, so `frame` should not.
 */
export function runFrames(ctx: Context, renderer: Pick<Renderer, 'takeStats' | 'onMeasured'>, frame: (now: number) => void): FrameLoop {
  let raf = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  const wake = () => {
    if (stopped || raf) return;
    if (timer !== null) clearTimeout(timer);
    timer = null;
    raf = requestAnimationFrame(tick);
  };
  const tick = (now: number) => {
    raf = 0;
    ctx.adapter.apply(renderer.takeStats());
    frame(now);
    const next = ctx.nextRepaint();
    if (next === 0) wake();
    else if (next < Infinity) timer = setTimeout(wake, next * 1000);
  };

  ctx.wake = wake;
  // Each frame with glass is measured, so waking for every measurement would never sleep: only
  // one that changes how the glass looks draws again.
  renderer.onMeasured = () => {
    if (!raf && ctx.adapter.apply(renderer.takeStats())) wake();
  };
  wake();
  return {
    wake,
    stop() {
      stopped = true;
      if (raf) cancelAnimationFrame(raf);
      if (timer !== null) clearTimeout(timer);
      if (ctx.wake === wake) ctx.wake = null;
      renderer.onMeasured = null;
    },
  };
}
