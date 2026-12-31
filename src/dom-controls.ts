import { vec2, type Rect } from './geometry.ts';
import type { Ui } from './ui/ui.ts';
import { Checkbox } from './widgets/checkbox.ts';
import { Switch, type SwitchOptions } from './widgets/switch.ts';
import { Segmented, type MeasureLabel, type SegmentedOptions } from './widgets/segmented.ts';

function target(host: HTMLElement, role: string, label: string) {
  const el = host.ownerDocument.createElement('button');
  el.type = 'button';
  el.setAttribute('role', role);
  el.setAttribute('aria-label', label);
  el.style.cssText = 'all:initial;position:absolute;cursor:pointer;touch-action:pan-y;pointer-events:auto;box-sizing:border-box';
  el.onfocus = () => { if (el.matches(':focus-visible')) el.style.outline = '2px solid Highlight'; };
  el.onblur = () => { el.style.outline = ''; };
  host.append(el);
  return el;
}

function position(el: HTMLButtonElement, bounds: Rect, checked: boolean, inert: boolean) {
  const hidden = !bounds.isPositive();
  const inactive = inert || hidden;
  if (el.disabled !== inactive) el.disabled = inactive;
  if (el.inert !== inactive) el.inert = inactive;
  el.style.visibility = hidden ? 'hidden' : 'visible';
  el.style.pointerEvents = el.disabled ? 'none' : 'auto';
  el.setAttribute('aria-checked', String(checked));
  if (hidden) return;
  el.style.left = bounds.min.x+'px';
  el.style.top = bounds.min.y+'px';
  el.style.width = bounds.width()+'px';
  el.style.height = bounds.height()+'px';
}

function track(host: HTMLElement, el: HTMLButtonElement, model: Switch | Segmented | Checkbox, wake: () => void) {
  let pointer: number | undefined;
  const point = (e: PointerEvent) => {
    const box = host.getBoundingClientRect();
    return vec2(e.clientX-box.left-host.clientLeft, e.clientY-box.top-host.clientTop);
  };
  el.onpointerdown = e => {
    if (el.disabled || !e.isPrimary || e.button !== 0 || pointer !== undefined) return;
    pointer = e.pointerId;
    if (!(model instanceof Checkbox)) el.setPointerCapture(pointer);
    if (model instanceof Checkbox) model.press(point(e));
    else model.press(point(e).x);
    wake();
  };
  el.onpointermove = e => {
    if (pointer !== e.pointerId) return;
    if (model instanceof Checkbox) model.pointer(point(e), el.matches(':hover'));
    else model.drag(point(e).x);
    wake();
  };
  if (model instanceof Checkbox) el.onpointerleave = e => {
    if (pointer !== e.pointerId) return;
    pointer = undefined;
    model.release(point(e), false);
    wake();
  };
  el.onpointerup = el.onpointercancel = el.onlostpointercapture = e => {
    if (pointer !== e.pointerId) return;
    pointer = undefined;
    if (model instanceof Checkbox) model.release(point(e), el.matches(':hover'));
    else if (!el.disabled && e.type === 'pointerup') model.release(point(e).x);
    else model.cancel();
    wake();
  };
  return () => {
    if (pointer === undefined) return;
    if (el.hasPointerCapture(pointer)) el.releasePointerCapture(pointer);
    pointer = undefined;
    if (model instanceof Checkbox) model.release(vec2(0,0), false);
    else model.cancel();
  };
}

/** Place the host over the canvas in the same CSS coordinate system. */
export class DomSwitch extends Switch {
  readonly element: HTMLButtonElement;
  private readonly stopTracking: () => void;
  onchange?: (on: boolean) => void;

  constructor(host: HTMLElement, label: string, wake: () => void, on = false, options: SwitchOptions = {}) {
    super(on, options);
    this.element = target(host, 'switch', label);
    this.stopTracking = track(host, this.element, this, wake);
    this.element.onclick = event => {
      if (event.detail === 0) { this.toggle(); wake(); }
    };
  }

  draw(ui: Ui) {
    const inert = ui.ctx.isInert;
    const changed = ui.ctx.withInert(() => ui.switch(this, r => {
      position(this.element, r.intersect(ui.clip), this.on, inert);
      if (this.element.disabled) this.stopTracking();
    }));
    if (changed) this.onchange?.(this.on);
    return changed;
  }

  dispose() { this.stopTracking(); this.element.remove(); }
}

export class DomCheckbox extends Checkbox {
  readonly element: HTMLButtonElement;
  private readonly stopTracking: () => void;
  onchange?: (on: boolean) => void;

  constructor(host: HTMLElement, label: string, wake: () => void, on = false) {
    super(label, on);
    this.element = target(host, 'checkbox', label);
    this.stopTracking = track(host, this.element, this, wake);
    this.element.onclick = () => {
      this.toggle();
      wake();
      this.onchange?.(this.on);
    };
  }

  draw(ui: Ui) {
    const inert = ui.ctx.isInert;
    if (this.element.getAttribute('aria-label') !== this.label) this.element.setAttribute('aria-label', this.label);
    ui.ctx.withInert(() => ui.checkbox(this, r => {
      position(this.element, r.intersect(ui.clip), this.on, inert);
      if (this.element.disabled) this.stopTracking();
    }));
  }

  dispose() { this.stopTracking(); this.element.remove(); }
}

export class DomSegmented extends Segmented {
  readonly group: HTMLDivElement;
  private readonly stops: Array<() => void> = [];
  readonly elements: HTMLButtonElement[];
  onchange?: (label: string, index: number) => void;

  constructor(host: HTMLElement, name: string, labels: readonly string[], measure: MeasureLabel,
    wake: () => void, selected = 0, options: SegmentedOptions = {}) {
    if (!labels.length) throw Error('DomSegmented needs at least one option.');
    super(labels, Math.max(0, Math.min(labels.length-1, Math.round(selected))), measure, options);
    this.group = host.ownerDocument.createElement('div');
    this.group.setAttribute('role', 'radiogroup');
    this.group.setAttribute('aria-label', name);
    this.group.style.cssText = 'position:absolute;inset:0;pointer-events:none';
    host.append(this.group);
    this.elements = labels.map((label, i) => {
      const el = target(this.group, 'radio', label);
      this.stops.push(track(host, el, this, wake));
      const choose = (next: number) => {
        if (next === this.selected) return;
        this.selected = next;
        wake();
        this.onchange?.(labels[next]!, next);
      };
      el.onclick = e => { if (e.detail === 0) choose(i); };
      el.onkeydown = e => {
        const active = this.elements.filter(button => !button.disabled);
        const current = active.indexOf(el);
        if (current < 0) return;
        const n = active.length;
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? n-1 :
          ['ArrowLeft','ArrowUp'].includes(e.key) ? (current+n-1)%n :
          ['ArrowRight','ArrowDown'].includes(e.key) ? (current+1)%n : null;
        if (next === null) return;
        e.preventDefault();
        const button = active[next]!;
        choose(this.elements.indexOf(button));
        button.focus({preventScroll:true});
      };
      return el;
    });
  }

  draw(ui: Ui) {
    const inert = ui.ctx.isInert;
    const changed = ui.ctx.withInert(() => ui.segmented(this, cells => cells.forEach((r, i) => {
      const el = this.elements[i]!;
      position(el, r.intersect(ui.clip), i === this.selected, inert);
      if (el.disabled) this.stops[i]!();
      el.tabIndex = -1;
    })));
    const selected = this.elements[this.selected]!;
    const entry = selected.disabled ? this.elements.find(el => !el.disabled) : selected;
    this.group.inert = !entry;
    if (entry) entry.tabIndex = 0;
    if (changed) {
      if (this.group.contains(this.group.ownerDocument.activeElement)) entry?.focus({preventScroll:true});
      this.onchange?.(this.labels[this.selected]!, this.selected);
    }
    return changed;
  }

  dispose() { this.stops.forEach(stop => stop()); this.group.remove(); }
}
