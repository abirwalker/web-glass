import { Button } from './widgets/button.ts';
import { Popup } from './widgets/popup.ts';
import { MorphLayout, type MorphSelectOptions } from './widgets/morph-select.ts';
import type { Color } from './color.ts';
import { vec2, type Rect } from './geometry.ts';
import { cssFont } from './gpu/text.ts';
import type { MenuItemOptions, SelectLabel, Ui } from './ui/ui.ts';
import { Select, type SelectOptions } from './widgets/select.ts';

function ink(color: Color) {
  return `rgb(${color.r*255} ${color.g*255} ${color.b*255} / ${color.a})`;
}

function place(element: HTMLElement, bounds: Rect) {
  element.style.left = `${bounds.min.x}px`;
  element.style.top = `${bounds.min.y}px`;
  element.style.width = `${bounds.width()}px`;
  element.style.height = `${bounds.height()}px`;
}

let sequence = 0;

class PopupControls {
  readonly root: HTMLDivElement;
  readonly trigger: HTMLButtonElement;
  readonly menu: HTMLDivElement;
  readonly rows: HTMLButtonElement[];
  private readonly state: Select | DomMenu;
  private readonly events = new AbortController();
  private wake: () => void;
  private readonly selectedFirst: boolean;

  constructor(host: HTMLElement, name: string, state: Select | DomMenu, options: readonly string[],
    wake: () => void, pick: (index: number) => void, selectedFirst = false) {
    this.state = state;
    this.selectedFirst = selectedFirst;
    this.wake = wake;
    const doc = host.ownerDocument;
    this.root = doc.createElement('div');
    this.root.style.cssText = 'position:absolute;inset:0;pointer-events:none';
    this.menu = doc.createElement('div');
    this.menu.id = `glass-options-${++sequence}`;
    this.menu.setAttribute('role', 'menu');
    this.menu.setAttribute('aria-label', name);
    this.menu.inert = true;
    const button = (text: string) => {
      const el = doc.createElement('button');
      el.type = 'button';
      el.style.cssText = 'all:initial;position:absolute;box-sizing:border-box;cursor:pointer;pointer-events:auto;white-space:pre';
      const label = doc.createElement('span');
      label.style.cssText = 'all:initial;visibility:inherit;position:absolute;white-space:pre;pointer-events:none;transform-origin:left center';
      label.textContent = text;
      el.append(label);
      el.onfocus = () => {
        if (el.matches(':focus-visible')) el.style.outline = '2px solid Highlight';
        el.style.outlineOffset = '-3px';
      };
      el.onblur = () => { el.style.outline = 'initial'; };
      return el;
    };
    this.trigger = button(state instanceof Select ? state.value() : name);
    this.trigger.setAttribute('aria-haspopup', 'menu');
    this.trigger.setAttribute('aria-controls', this.menu.id);
    this.trigger.setAttribute('aria-expanded', 'false');
    this.trigger.onclick = () => this.toggle(!state.open);
    this.rows = options.map((text, index) => {
      const row = button(text);
      row.tabIndex = -1;
      row.setAttribute('role', state instanceof Select ? 'menuitemradio' : 'menuitem');
      const highlight = () => {
        if (state.highlighted !== index) {
          state.highlighted = index;
          wake();
        }
      };
      row.addEventListener('focus', highlight);
      row.onpointermove = e => { if (e.pointerType === 'mouse' && state.highlighted !== index) row.focus({preventScroll:true}); };
      row.onclick = () => {
        this.toggle(false);
        pick(index);
      };
      return row;
    });
    this.menu.append(...this.rows);
    this.root.append(this.trigger, this.menu);
    this.root.hidden = true;
    host.append(this.root);
    const model = state.button;
    let pointer: number | undefined;
    const point = (e: PointerEvent) => {
      const box = host.getBoundingClientRect();
      return vec2(e.clientX - box.left, e.clientY - box.top);
    };
    this.trigger.onpointerdown = e => {
      if (e.button !== 0 || !e.isPrimary || pointer !== undefined) return;
      pointer = e.pointerId;
      model.press(point(e));
      wake();
    };
    const { signal } = this.events;
    doc.addEventListener('pointermove', e => {
      if (pointer !== e.pointerId) return;
      model.pointer(point(e));
      wake();
    }, { signal });
    const release = (e: PointerEvent) => {
      if (pointer !== e.pointerId) return;
      pointer = undefined;
      model.release(point(e));
      wake();
    };
    doc.addEventListener('pointerup', release, { signal });
    doc.addEventListener('pointercancel', release, { signal });
    doc.defaultView?.addEventListener('blur', () => {
      if (pointer === undefined) return;
      pointer = undefined;
      model.release(vec2(-1, -1));
      wake();
    }, { signal });

    this.root.onkeydown = event => {
      const key = event.key;
      if (key === 'Tab') {
        if (state.open) this.toggle(false);
        return;
      }
      if (key === 'Escape' && state.open) this.toggle(false);
      else if (['ArrowUp','ArrowDown','Home','End'].includes(key)) {
        const wasOpen = state.open;
        if (!wasOpen) this.toggle(true);
        const rows = Array.from(this.menu.querySelectorAll<HTMLButtonElement>('button:enabled'));
        const index = rows.findIndex(row => row === doc.activeElement);
        if (key === 'ArrowUp' && !wasOpen && !(state instanceof Select)) rows.at(-1)?.focus({ preventScroll: true });
        else if (key === 'Home') rows[0]?.focus({ preventScroll: true });
        else if (key === 'End') rows.at(-1)?.focus({ preventScroll: true });
        else if (wasOpen) rows[index + (key === 'ArrowDown' ? 1 : -1)]?.focus({preventScroll:true});
      } else return;
      event.preventDefault();
    };
    const outside = (target: EventTarget | null) => {
      if (state.open && !this.root.contains(target as Node | null)) this.toggle(false, false);
    };
    doc.addEventListener('pointerdown', event => outside(event.target), { signal:this.events.signal });
    this.root.addEventListener('focusout', event => outside(event.relatedTarget));
  }

  private toggle(open: boolean, focus = true) {
    this.state.open = open;
    const current = this.rows[this.state instanceof Select ? this.state.selected : 0]!;
    if (open && this.selectedFirst) this.menu.replaceChildren(current, ...this.rows.filter(row => row !== current));
    this.menu.inert = !open;
    this.trigger.setAttribute('aria-expanded', String(open));
    this.trigger.style.pointerEvents = open ? 'none' : 'auto';
    // Keyboard input can reach the next row before the first animation frame.
    if (open) {
      for (const row of this.rows) {
        row.style.visibility = 'visible';
        row.style.opacity = '0';
      }
    } else this.trigger.style.visibility = 'visible';
    if (focus) (open ? current : this.trigger).focus({preventScroll:true});
    this.wake();
  }

  label = (index: number | null, frame: SelectLabel) => {
    const { bounds, position, layout, color, scale, clip, blur } = frame;
    const button = index === null ? this.trigger : this.rows[index]!;
    const span = button.firstElementChild as HTMLElement;
    place(button, bounds);
    button.style.opacity = '1';
    button.style.visibility = 'visible';
    button.style.pointerEvents = index === null ? (this.state.open ? 'none' : 'auto') : (this.state.open ? 'auto' : 'none');
    span.style.color = ink(color);
    span.style.font = cssFont(layout.style, layout.style.size);
    span.style.lineHeight = `${layout.height}px`;
    span.style.left = `${position.x-bounds.min.x}px`;
    span.style.top = `${position.y-bounds.min.y}px`;
    span.style.transform = `scale(${scale})`;
    span.style.filter = blur > 0.5 ? `blur(${blur}px)` : '';
    const visible = clip.intersect(bounds);
    button.style.clipPath = index === null ? 'none' :
      `inset(${visible.min.y-bounds.min.y}px ${bounds.max.x-visible.max.x}px ${bounds.max.y-visible.max.y}px ${visible.min.x-bounds.min.x}px)`;
    span.style.maxWidth = `${Math.max(0, Math.min(bounds.max.x, clip.max.x)-position.x) / scale}px`;
    span.style.overflow = 'hidden';
  };


  finish(progress: number) {
    if (this.state.open !== (this.trigger.getAttribute('aria-expanded') === 'true')) this.toggle(this.state.open, false);
    if (!this.state.open && progress === 0) {
      for (const row of this.rows) row.style.visibility = 'hidden';
    }
  }

  dispose() {
    this.events.abort();
    this.root.remove();
  }
}

export interface DomMenuItem extends MenuItemOptions {
  label: string;
  divider?: boolean;
  onSelect: () => void;
}

/** Native action buttons over the same glass and row layout used by Ui.menuButton. */
export class DomMenu {
  readonly button: Button;
  readonly popup: Popup;
  readonly items: readonly DomMenuItem[];
  private readonly controls: PopupControls;
  highlighted = -1;

  constructor(host: HTMLElement, button: Button, items: readonly DomMenuItem[], wake: () => void, popup = new Popup()) {
    if (!button.label || !items.length) throw new Error('DomMenu needs a labeled trigger and at least one action.');
    this.button = button;
    this.popup = popup;
    this.items = items;
    this.controls = new PopupControls(host, button.label, this, items.map(item => item.label), wake,
      index => items[index]!.onSelect());
  }

  get trigger() { return this.controls.trigger; }
  get open() { return this.popup.open; }
  set open(value: boolean) { this.popup.open = value; }

  draw(ui: Ui) {
    this.controls.root.hidden = false;
    ui.ctx.withInert(() => ui.menuButton(this.button, this.popup, menu => {
      this.items.forEach((item, i) => {
        if (item.divider) menu.separator();
        const row = this.controls.rows[i]!;
        if (item.checked === undefined && row.hasAttribute('aria-checked')) {
          row.setAttribute('role', 'menuitem');
          row.removeAttribute('aria-checked');
        } else if (item.checked !== undefined) {
          row.setAttribute('role', 'menuitemcheckbox');
          row.setAttribute('aria-checked', String(item.checked));
        }
        menu.menuItem(item.label, item, {
          highlighted: this.open && this.highlighted === i,
          renderLabel: label => this.controls.label(i, label),
        });
      });
    }, label => this.controls.label(null, label)));
    this.controls.finish(this.popup.progress());
  }

  dispose() { this.controls.dispose(); }
}

/** Native input and labels for Ui.select. Position the host over the same canvas. */
export class DomSelect extends Select {
  protected readonly controls: PopupControls;
  private lastSelected = -1;
  onchange?: (value: string, index: number) => void;

  constructor(host: HTMLElement, name: string, options: readonly string[], wake: () => void,
    selected = 0, settings: SelectOptions = {}) {
    super(options, selected, settings);
    this.controls = new PopupControls(host, name, this, options, wake, index => {
      const changed = this.selected !== index;
      this.selected = index;
      this.syncValue();
      if (changed) this.onchange?.(this.value(), index);
    }, this instanceof DomMorphSelect);
    this.syncValue();
  }

  get root() { return this.controls.root; }
  get trigger() { return this.controls.trigger; }
  get rows() { return this.controls.rows; }
  get menu() { return this.controls.menu; }

  protected syncValue() {
    const value = this.value();
    if (this.trigger.value === value && this.lastSelected === this.selected) return;
    this.lastSelected = this.selected;
    this.trigger.value = value;
    this.trigger.firstElementChild!.textContent = value;
    this.trigger.setAttribute('aria-label', `${this.menu.getAttribute('aria-label')}: ${value}`);
    this.rows.forEach((row, i) => row.setAttribute('aria-checked', String(i === this.selected)));
  }

  draw(ui: Ui) {
    this.syncValue();
    this.root.hidden = false;
    ui.ctx.withInert(() => ui.select(this, this.controls.label));
    this.controls.finish(this.popup.progress());
  }

  dispose() { this.controls.dispose(); }
}

/** A single expanding surface. Unlike Select, the chosen row stays at the trigger's edge. */
export class DomMorphSelect extends DomSelect {
  readonly morph = new MorphLayout();
  private readonly track: HTMLDivElement;
  popupWidth?: number;

  constructor(host: HTMLElement, name: string, options: readonly string[], wake: () => void,
    selected = 0, settings: MorphSelectOptions = {}) {
    super(host, name, options, wake, selected, settings);
    this.popupWidth = settings.popupWidth;
    const scroll = this.morph.scroll;
    const now = () => performance.now()/1000;
    this.root.addEventListener('keydown', e => {
      if (this.open && ['ArrowDown','ArrowUp','Home','End'].includes(e.key)) {
        this.morph.reveal(this.highlighted);
        wake();
      }
    });
    this.menu.addEventListener('wheel', e => {
      if (!this.open || !scroll.max() || !e.deltaY || e.ctrlKey) return;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? this.rows[0]!.offsetHeight : e.deltaMode === 2 ? host.clientHeight : 1;
      scroll.wheel(e.deltaY * unit, now());
      wake();
    }, {passive:false});
    const track = this.track = host.ownerDocument.createElement('div');
    track.style.cssText = 'position:absolute;pointer-events:auto;touch-action:none';
    track.setAttribute('aria-hidden','true');
    let grab: number | undefined;
    const engage = (active: boolean) => {
      this.morph.barEngaged = active;
      wake();
    };
    track.onpointerenter = () => engage(true);
    track.onpointerleave = () => { if (grab === undefined) engage(false); };
    const moveBar = (e: PointerEvent) => {
      const bar = this.morph.bar;
      if (!bar) return;
      const bounds = track.getBoundingClientRect();
      const y = (e.clientY - bounds.top) * bar.hit.height() / bounds.height;
      const travel = bar.hit.height() - bar.thumb.height();
      if (travel <= 0) return;
      if (grab === undefined) {
        const at = y - (bar.thumb.min.y - bar.hit.min.y);
        grab = at >= 0 && at <= bar.thumb.height() ? at : bar.thumb.height()/2;
      }
      scroll.jump((y - grab) / travel * scroll.max(), now());
    };
    let start = 0, dragged = false;
    let pointer: number | undefined;
    this.menu.onpointerdown = e => {
      if (!e.isPrimary || e.button !== 0) return;
      dragged = false;
      if (!scroll.max()) return;
      pointer = e.pointerId;
      start = e.clientY;
      (e.target as HTMLElement).setPointerCapture(pointer);
      if (e.target === track) {
        e.preventDefault();
        moveBar(e);
      } else scroll.press(start, now());
      wake();
    };
    this.menu.onpointermove = e => {
      if (pointer !== e.pointerId) return;
      dragged ||= Math.abs(start-e.clientY) > 5;
      if (grab !== undefined) moveBar(e);
      else if (dragged) scroll.drag(e.clientY, now());
      wake();
    };
    this.menu.onpointerup = this.menu.onpointercancel = this.menu.onlostpointercapture = e => {
      if (pointer !== e.pointerId) return;
      pointer = undefined;
      if (grab !== undefined) {
        if (e.type === 'pointerup') moveBar(e);
        grab = undefined;
        engage(false);
      } else if (e.type === 'pointerup') scroll.release(now());
      else scroll.cancel();
      wake();
    };
    this.menu.addEventListener('click', e => {
      if (dragged && e.detail) e.stopPropagation();
    }, true);
  }

  override draw(ui: Ui) {
    this.syncValue();
    this.root.hidden = false;
    const visible = new Set<HTMLButtonElement>();
    ui.morphSelect(this, (index, label) => {
      const button = index === null ? this.trigger : this.rows[index]!;
      visible.add(button);
      button.style.touchAction = index !== null && this.morph.scroll.max() ? 'none' : 'auto';
      button.style.borderRadius = `${label.bounds.height()/2 - (index === null ? 0 : this.morph.inset)}px`;
      this.controls.label(index, label);
    });
    this.controls.finish(1);
    const bar = this.morph.bar;
    this.track.hidden = !bar;
    if (bar) {
      if (!this.track.isConnected) this.menu.append(this.track);
      place(this.track, bar.hit);
    } else this.morph.barEngaged = false;
    if (!visible.has(this.trigger)) this.trigger.style.visibility = 'hidden';
    for (const row of this.rows) {
      if (visible.has(row)) continue;
      // Offscreen buttons must still accept keyboard focus before the next scroll frame.
      if (this.open) {
        if (row.style.top !== '-100%') {
          row.style.top = '-100%';
          row.style.opacity = '0';
          row.style.pointerEvents = 'none';
        }
      } else if (row.style.visibility !== 'hidden') row.style.visibility = 'hidden';
    }
  }
}
