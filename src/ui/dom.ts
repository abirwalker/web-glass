/**
 * Feeds a canvas's pointer events and the page's keys to a {@link Context}, and gives its text
 * fields a hidden native input to type into. Positions are in CSS pixels from the canvas's top
 * left, which are the context's points.
 */
import { vec2, type Rect } from '../geometry.ts';
import type { Context, TextHost, TextKind } from './context.ts';

/**
 * A text host on an `<input>`, or a `<textarea>` for several lines, kept out of sight over the
 * caret so the IME's window opens next to it. The browser does the editing, the control only
 * draws the result.
 */
class InputHost implements TextHost {
  readonly input = document.createElement('input');
  readonly area = document.createElement('textarea');
  private last = { value: '', anchor: 0, caret: 0 };
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: Context;

  constructor(canvas: HTMLCanvasElement, ctx: Context) {
    this.canvas = canvas;
    this.ctx = ctx;
    this.input.autocomplete = 'off';
    // Off, so its lines are only the ones the text breaks itself; the control wraps the rest.
    this.area.wrap = 'off';
    this.setUp(this.input, false);
    this.setUp(this.area, true);
    document.addEventListener('selectionchange', this.report);
  }

  /** The element that edits `kind`. */
  element(kind: TextKind): HTMLInputElement | HTMLTextAreaElement {
    return kind === 'lines' ? this.area : this.input;
  }

  edit(value: string, anchor: number, caret: number, at: Rect, kind: TextKind) {
    const i = this.element(kind);
    if (i instanceof HTMLInputElement) {
      const type = kind === 'password' ? 'password' : 'text';
      if (i.type !== type) i.type = type;
    }
    if (i.value !== value) i.value = value;
    const [start, end, dir] = anchor <= caret ? [anchor, caret, 'forward' as const] : [caret, anchor, 'backward' as const];
    if (i.selectionStart !== start || i.selectionEnd !== end || i.selectionDirection !== dir) i.setSelectionRange(start, end, dir);
    this.last = { value, anchor, caret };
    const r = this.canvas.getBoundingClientRect();
    i.style.left = `${r.left + at.min.x}px`;
    i.style.top = `${r.top + at.min.y}px`;
    if (document.activeElement !== i) i.focus({ preventScroll: true });
  }

  stop() {
    this.focused()?.blur();
  }

  remove() {
    document.removeEventListener('selectionchange', this.report);
    this.input.remove();
    this.area.remove();
  }

  private setUp(i: HTMLElement, lines: boolean) {
    const ctx = this.ctx;
    i.spellcheck = false;
    i.setAttribute('aria-hidden', 'true');
    // 16 px keeps phones from zooming into it.
    Object.assign(i.style, {
      position: 'fixed', left: '0', top: '0', width: '1px', height: '16px', padding: '0', border: '0',
      opacity: '0', pointerEvents: 'none', fontSize: '16px', caretColor: 'transparent', resize: 'none', overflow: 'hidden',
    });
    document.body.append(i);
    i.addEventListener('input', this.report);
    i.addEventListener('select', this.report);
    i.addEventListener('keydown', e => {
      // Keys that move between controls go to the context; the rest edit the text. None reach
      // the page, whose shortcuts would fire while typing.
      e.stopPropagation();
      const plain = !e.altKey && !e.ctrlKey && !e.metaKey;
      // The textarea's own lines are not the ones drawn, so the control moves between them.
      const moves = lines && plain && (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'Home' || e.key === 'End');
      if (e.key === 'Tab' || e.key === 'Escape' || (e.key === 'Enter' && !lines) || moves) {
        e.preventDefault();
        ctx.keyDown(e.key, e.shiftKey);
      }
      // Arrows and Home move the selection after this event.
      setTimeout(this.report);
    });
    i.addEventListener('blur', e => {
      // Leaving the window keeps the control focused for when it comes back, and so does a move
      // to the other element, from a text field to a text area.
      if (document.hasFocus() && e.relatedTarget !== this.input && e.relatedTarget !== this.area) ctx.textBlur();
    });
  }

  private focused(): HTMLInputElement | HTMLTextAreaElement | null {
    const a = document.activeElement;
    return a === this.input ? this.input : a === this.area ? this.area : null;
  }

  private readonly report = () => {
    const i = this.focused();
    if (!i) return;
    const start = i.selectionStart ?? 0;
    const end = i.selectionEnd ?? 0;
    const [anchor, caret] = i.selectionDirection === 'backward' ? [end, start] : [start, end];
    const l = this.last;
    if (i.value === l.value && anchor === l.anchor && caret === l.caret) return;
    this.last = { value: i.value, anchor, caret };
    this.ctx.textInput(i.value, anchor, caret);
  };
}

/** Starts listening and returns a function that stops. */
export function listen(canvas: HTMLCanvasElement, ctx: Context): () => void {
  const host = new InputHost(canvas, ctx);
  ctx.textHost = host;
  const at = (e: MouseEvent) => {
    const r = canvas.getBoundingClientRect();
    return vec2(e.clientX - r.left, e.clientY - r.top);
  };
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    // Captured, so a drag keeps its control when it leaves the canvas.
    canvas.setPointerCapture(e.pointerId);
    // A phone opens its keyboard only for an input focused within the press itself.
    const text = ctx.textFieldAt(at(e));
    if (text) host.element(text).focus({ preventScroll: true });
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
    // Home and End stay the page's; only a focused text area takes them, from its own element.
    if (e.altKey || e.ctrlKey || e.metaKey || e.key === 'Home' || e.key === 'End') return;
    if (ctx.keyDown(e.key, e.shiftKey)) e.preventDefault();
  };
  // Keeps the hidden input focused through a press on the canvas; the context decides focus.
  const keepFocus = (e: MouseEvent) => e.preventDefault();
  canvas.addEventListener('mousedown', keepFocus);
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', cancel);
  canvas.addEventListener('wheel', wheel, { passive: false });
  addEventListener('keydown', key);
  return () => {
    canvas.removeEventListener('mousedown', keepFocus);
    canvas.removeEventListener('pointerdown', down);
    canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('pointerup', up);
    canvas.removeEventListener('pointercancel', cancel);
    canvas.removeEventListener('wheel', wheel);
    removeEventListener('keydown', key);
    host.remove();
    if (ctx.textHost === host) ctx.textHost = null;
  };
}
