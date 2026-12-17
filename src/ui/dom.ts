/**
 * Feeds a canvas's pointer events and the page's keys to a {@link Context}. Positions are in CSS
 * pixels from the canvas's top left, which are the context's points.
 */
import { vec2 } from '../geometry.ts';
import type { Context } from './context.ts';

/** Starts listening and returns a function that stops. */
export function listen(canvas: HTMLCanvasElement, ctx: Context): () => void {
  const at = (e: MouseEvent) => {
    const r = canvas.getBoundingClientRect();
    return vec2(e.clientX - r.left, e.clientY - r.top);
  };
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    // Captured, so a drag keeps its control when it leaves the canvas.
    canvas.setPointerCapture(e.pointerId);
    // A finger or pen drags scroll areas; a mouse uses the wheel and the scroll bar.
    ctx.pointerDown(at(e), e.pointerType !== 'mouse');
  };
  const move = (e: PointerEvent) => ctx.pointerMove(at(e));
  const up = (e: PointerEvent) => {
    if (e.button === 0) ctx.pointerUp(at(e));
  };
  const cancel = () => ctx.pointerCancel();
  const wheel = (e: WheelEvent) => {
    // Ctrl with the wheel is the browser's zoom, and a pinch on a trackpad arrives as it.
    if (e.ctrlKey) return;
    const unit = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? canvas.clientHeight : 1;
    ctx.wheel(vec2(e.deltaX * unit, e.deltaY * unit), at(e));
    e.preventDefault();
  };
  // The page's Tab, Space and arrows would move focus or scroll; the controls use them instead.
  const key = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (ctx.keyDown(e.key, e.shiftKey)) e.preventDefault();
  };
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', cancel);
  canvas.addEventListener('wheel', wheel, { passive: false });
  addEventListener('keydown', key);
  return () => {
    canvas.removeEventListener('pointerdown', down);
    canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('pointerup', up);
    canvas.removeEventListener('pointercancel', cancel);
    canvas.removeEventListener('wheel', wheel);
    removeEventListener('keydown', key);
  };
}
