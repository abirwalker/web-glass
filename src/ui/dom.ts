/**
 * Feeds a canvas's pointer events and the page's keys to a {@link Context}. Positions are in CSS
 * pixels from the canvas's top left, which are the context's points.
 */
import { vec2 } from '../geometry.ts';
import type { Context } from './context.ts';

/** Starts listening and returns a function that stops. */
export function listen(canvas: HTMLCanvasElement, ctx: Context): () => void {
  const at = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return vec2(e.clientX - r.left, e.clientY - r.top);
  };
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    // Captured, so a drag keeps its control when it leaves the canvas.
    canvas.setPointerCapture(e.pointerId);
    ctx.pointerDown(at(e));
  };
  const move = (e: PointerEvent) => ctx.pointerMove(at(e));
  const up = (e: PointerEvent) => {
    if (e.button === 0) ctx.pointerUp(at(e));
  };
  const cancel = () => ctx.pointerCancel();
  // The page's Tab, Space and arrows would move focus or scroll; the controls use them instead.
  const key = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (ctx.keyDown(e.key, e.shiftKey)) e.preventDefault();
  };
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', cancel);
  addEventListener('keydown', key);
  return () => {
    canvas.removeEventListener('pointerdown', down);
    canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('pointerup', up);
    canvas.removeEventListener('pointercancel', cancel);
    removeEventListener('keydown', key);
  };
}
