/**
 * Layout and controls, ported from rust-glass's Ui. A Ui places what is added to it in a column
 * or a row with the theme's spacing, on whole pixels, and draws the controls into the context's
 * paint list. Controls are the retained widgets of this library: pass the same object every
 * frame and it keeps its state, while the Ui routes input to it.
 *
 * Rows and columns size themselves from what they held in the last frame, as rust-glass's do, so
 * a row that changes size settles one frame later.
 */
import { backdropSurface, newKey } from '../adapt.ts';
import { Tuning } from '../animation.ts';
import { Color } from '../color.ts';
import { Rect, smoothstep, vec2, type Vec2 } from '../geometry.ts';
import { Corner, Glass, Material } from '../material.ts';
import { Surface } from '../theme.ts';
import type { TextStyle } from '../gpu/text.ts';
import type { Icon } from '../icon.ts';
import { Button, buttonContent } from '../widgets/button.ts';
import { popupPresence, type Popup } from '../widgets/popup.ts';
import { BAR_INSET, BAR_REST, BAR_WIDTH, barEnds, type ScrollArea } from '../widgets/scroll.ts';
import type { Segmented } from '../widgets/segmented.ts';
import { Slider } from '../widgets/slider.ts';
import { Switch } from '../widgets/switch.ts';
import { drawTabBar, type TabBar } from '../widgets/tab-bar.ts';
import type { Context, Response, Sense } from './context.ts';

export type Align = 'start' | 'center' | 'end';

type Dir = { readonly kind: 'vertical' } | { readonly kind: 'horizontal'; readonly row: number };

// Tooltips show one at a time, so they share one key for backdrop adaptation.
const TOOLTIP_KEY = newKey();
const MENU_ITEM_HEIGHT = 36;
const MENU_ITEM_CORNER = Corner.radius(14);

/** What a row of a menu shows besides its label. */
export interface MenuItemOptions {
  icon?: Icon;
  /** A keyboard shortcut shown at the end, such as `Ctrl N`. It is only a label. */
  shortcut?: string;
  /** Shows a check mark, for the chosen option. */
  checked?: boolean;
  /** Shows it in red, for an action that deletes something. */
  destructive?: boolean;
}
/** Seconds the pointer rests on a control before its tooltip shows. */
export const TOOLTIP_WAIT = 0.45;

export class Ui {
  readonly ctx: Context;
  readonly id: string;
  /** Where content may go. */
  readonly maxRect: Rect;
  /** Colors of text and fills drawn here: on the window background, or on glass. */
  surface: Surface;
  spacing: number;
  /** Where items narrower than a column go in it. */
  align: Align = 'start';
  /** Controls outside it take no input, as in a scroll area. */
  clip: Rect = Rect.EVERYTHING;
  private readonly dir: Dir;
  private cursor: Vec2;
  private content: Rect;
  private auto = 0;
  private first = true;
  private last: Response | null = null;

  constructor(ctx: Context, maxRect: Rect, id = 'ui', surface?: Surface, dir: Dir = { kind: 'vertical' }) {
    this.ctx = ctx;
    this.id = id;
    this.maxRect = maxRect;
    this.surface = surface ?? Surface.content(ctx.theme.dark);
    this.spacing = ctx.theme.spacing;
    this.dir = dir;
    this.cursor = maxRect.min;
    this.content = Rect.fromMinSize(maxRect.min, vec2(0, 0));
  }

  /** An id for the next control, stable as long as the layout adds the same things in the same order. */
  nextId(): string {
    return `${this.id}/${++this.auto}`;
  }

  availableWidth(): number {
    return Math.max(this.maxRect.max.x - this.cursor.x, 0);
  }
  availableHeight(): number {
    return Math.max(this.maxRect.max.y - this.cursor.y, 0);
  }

  /** The rectangle the content took so far. */
  used(): Rect {
    return this.content;
  }

  /** Takes room for an item of `size` after the last one, and returns where it goes. */
  allocate(size: Vec2): Rect {
    const gap = this.first ? 0 : this.spacing;
    this.first = false;
    let r: Rect;
    if (this.dir.kind === 'vertical') {
      this.cursor = vec2(this.cursor.x, this.cursor.y + gap);
      const free = Math.max(this.maxRect.width() - size.x, 0);
      const x = this.maxRect.min.x + (this.align === 'center' ? free * 0.5 : this.align === 'end' ? free : 0);
      r = Rect.fromMinSize(vec2(x, this.cursor.y), size);
      this.cursor = vec2(this.cursor.x, this.cursor.y + size.y);
    } else {
      this.cursor = vec2(this.cursor.x + gap, this.cursor.y);
      const y = this.maxRect.min.y + Math.max((this.dir.row - size.y) * 0.5, 0);
      r = Rect.fromMinSize(vec2(this.cursor.x, y), size);
      this.cursor = vec2(this.cursor.x + size.x, this.cursor.y);
    }
    this.content = this.content.union(r);
    // Whole pixels keep edges and text crisp.
    return r.snap(this.ctx.pixelsPerPoint);
  }

  /** Empty room of `amount` points along the layout. */
  space(amount: number) {
    if (this.dir.kind === 'vertical') this.cursor = vec2(this.cursor.x, this.cursor.y + amount);
    else this.cursor = vec2(this.cursor.x + amount, this.cursor.y);
    this.content = this.content.union(Rect.fromMinSize(this.cursor, vec2(0, 0)));
  }

  /** Lays out what `f` adds in a row, aligned in the available width. */
  horizontal<R>(f: (ui: Ui) => R, align: Align = 'start'): R {
    const id = this.nextId();
    const prev = this.ctx.sizeOf(id) ?? vec2(0, 0);
    const avail = this.availableWidth();
    const gap = this.first ? 0 : this.spacing;
    const start = this.dir.kind === 'horizontal' ? this.cursor.add(vec2(gap, 0)) : this.cursor.add(vec2(0, gap));
    const x = start.x + (align === 'center' ? Math.max((avail - prev.x) * 0.5, 0) : align === 'end' ? Math.max(avail - prev.x, 0) : 0);
    // Nested in another row: centered in it too.
    const y = this.dir.kind === 'horizontal' ? this.maxRect.min.y + Math.max((this.dir.row - prev.y) * 0.5, 0) : start.y;
    const max = new Rect(vec2(x, y), vec2(Math.max(this.maxRect.max.x, x), this.maxRect.max.y));
    const ui = new Ui(this.ctx, max, id, this.surface, { kind: 'horizontal', row: prev.y });
    ui.spacing = this.spacing;
    ui.clip = this.clip;
    const out = f(ui);
    const used = ui.content.size();
    this.ctx.remember(id, used);
    this.allocate(align === 'start' || this.dir.kind === 'horizontal' ? used : vec2(avail, used.y));
    return out;
  }

  /** Lays out what `f` adds in a column `width` points wide. */
  vertical<R>(width: number, f: (ui: Ui) => R): R {
    const id = this.nextId();
    const prev = this.ctx.sizeOf(id) ?? vec2(0, 0);
    const gap = this.first ? 0 : this.spacing;
    const start = this.dir.kind === 'horizontal'
      ? vec2(this.cursor.x + gap, this.maxRect.min.y + Math.max((this.dir.row - prev.y) * 0.5, 0))
      : this.cursor.add(vec2(0, gap));
    const ui = new Ui(this.ctx, new Rect(start, vec2(start.x + width, this.maxRect.max.y)), id, this.surface);
    ui.spacing = this.spacing;
    ui.clip = this.clip;
    const out = f(ui);
    const used = ui.content.size();
    this.ctx.remember(id, used);
    this.allocate(vec2(width, used.y));
    return out;
  }

  /** Registers `rect` for input as the control `id`. */
  interact(id: string, rect: Rect, sense: Sense): Response {
    this.last = this.ctx.interact(id, rect, sense, this.clip);
    return this.last;
  }

  /** How the control added last was used, as for {@link Ui.tooltip}. */
  lastResponse(): Response | null {
    return this.last;
  }

  /** Text in the body size and the surface's text color. */
  label(text: string, style: Partial<TextStyle> = {}, color?: Color): Rect {
    const glyphs = this.ctx.paint.glyphs;
    const st: TextStyle = { size: this.ctx.theme.bodySize, ...style };
    if (!glyphs) return this.allocate(vec2(0, st.size));
    const l = glyphs.layout(text, st);
    const r = this.allocate(vec2(l.width, l.height));
    this.ctx.paint.text(r.min, l, color ?? this.surface.textColor());
    return r;
  }
  /** Less important text. */
  secondary(text: string): Rect {
    return this.label(text, {}, this.surface.secondaryColor());
  }
  /** Semibold text. */
  strong(text: string): Rect {
    return this.label(text, { weight: 600 });
  }

  /** Adds `button` and returns `true` when it was clicked. */
  button(button: Button): boolean {
    return this.drawButton(button, 1).clicked;
  }

  /**
   * Adds `button`, which opens `popup` as a menu of what `f` adds, such as {@link Ui.menuItem}s.
   * The button's glass turns into the menu and the menu flows back into it. Set `popup.open` to
   * `false` when an item is chosen. Returns what `f` returned, or `undefined` while it is closed.
   */
  menuButton<R>(button: Button, popup: Popup, f: (ui: Ui) => R): R | undefined {
    const b = this.drawButton(button, 1 - popupPresence(popup.progress()));
    if (b.clicked) popup.open = true;
    return this.popup(popup, b.rect, f);
  }

  /** Adds a row of a menu across the available width and returns `true` when it was chosen. */
  menuItem(label: string, options: MenuItemOptions = {}): boolean {
    const ctx = this.ctx;
    const rect = this.allocate(vec2(this.availableWidth(), MENU_ITEM_HEIGHT));
    const id = this.nextId();
    const r = this.interact(id, rect, 'click');
    ctx.focusable(id, rect);
    const hover = ctx.animate(id, r.hovered ? 1 : 0, Tuning.SNAP);
    const p = ctx.paint;
    p.fill(rect, MENU_ITEM_CORNER, this.surface.fillColor().fade(hover));
    const color = options.destructive ? Color.RED : this.surface.textColor();
    const cy = rect.center().y;
    let x = rect.min.x + 12;
    if (options.icon) {
      p.icon(vec2(x + 9, cy), 18, options.icon, color);
      x += 30;
    }
    const glyphs = p.glyphs;
    if (glyphs) {
      const l = glyphs.layout(label, { size: ctx.theme.bodySize, weight: 500 });
      p.text(vec2(x, cy - l.height * 0.5), l, color);
    }
    let right = rect.max.x - 12;
    if (options.checked) {
      p.icon(vec2(right - 8, cy), 16, 'Check', color);
      right -= 24;
    }
    if (options.shortcut && glyphs) {
      const l = glyphs.layout(options.shortcut, { size: ctx.theme.captionSize });
      p.text(vec2(right - l.width, cy - l.height * 0.5), l, this.surface.secondaryColor());
    }
    this.focusRing(id, rect, MENU_ITEM_CORNER);
    return r.clicked;
  }

  // Draws `button` with its surface and label at opacity `fade`, so a menu button can hand its
  // glass over to its menu. Returns where its surface was drawn.
  private drawButton(button: Button, fade: number): { clicked: boolean; rect: Rect } {
    const glyphs = this.ctx.paint.glyphs;
    const measure = (label: string, size: number) => glyphs?.layout(label, { size, weight: 600 }).width ?? 0;
    const rect = this.allocate(button.measure(this.ctx.theme, measure));
    const id = this.nextId();
    const r = this.interact(id, rect, 'click');
    this.ctx.focusable(id, rect);
    if (r.pointer) button.pointer(r.pointer);
    if (r.pressed && r.pointer) button.press(r.pointer);
    if (r.released && r.pointer) button.release(r.pointer);
    const f = button.frame(rect, this.ctx.theme, this.surface, this.ctx.dt, this.ctx.adapter);
    const p = this.ctx.paint;
    for (const c of f.fills) p.fill(f.rect, f.corner, c.fade(fade));
    if (f.glass) p.addGlass(f.glass.withPresence(f.glass.presence * fade));
    const color = f.labelColor.fade(fade);
    const label = button.label && glyphs ? glyphs.layout(button.label, { size: f.fontSize, weight: 600 }) : null;
    const at = buttonContent(f, label?.width ?? 0);
    if (f.icon) p.icon(at.iconCenter, f.iconSize * f.labelScale, f.icon, color);
    if (label) p.textCentered(Rect.fromCenterSize(at.labelCenter, vec2(label.width, label.height)), label, color, f.labelScale);
    this.focusRing(id, f.rect, f.corner);
    if (f.moving) this.ctx.requestRepaint();
    return { clicked: r.clicked, rect: f.rect };
  }

  /** Adds `slider` across the available width and returns `true` when its value changed. */
  slider(slider: Slider): boolean {
    const rect = this.allocate(vec2(this.availableWidth(), Slider.height(this.ctx.theme, slider.scale)));
    const id = this.nextId();
    const r = this.interact(id, rect, 'drag');
    this.ctx.focusable(id, rect);
    const before = slider.value;
    if (r.pressed && r.pointer) slider.press(r.pointer.x);
    if (r.held && r.pointer) slider.drag(r.pointer.x);
    if (r.released) slider.release();
    if (r.focused) {
      if (this.ctx.takeKey('ArrowRight') || this.ctx.takeKey('ArrowUp')) slider.nudge(1);
      if (this.ctx.takeKey('ArrowLeft') || this.ctx.takeKey('ArrowDown')) slider.nudge(-1);
    }
    const f = slider.frame(rect, this.ctx.theme, this.surface, this.ctx.dt, this.ctx.pixelsPerPoint);
    const p = this.ctx.paint;
    p.fill(f.track, Corner.CAPSULE, f.trackColor);
    p.fill(f.fill, Corner.CAPSULE, f.fillColor);
    for (const t of f.ticks) p.fill(t, Corner.CAPSULE, f.tickColor);
    p.addGlass(f.glass);
    this.focusRing(id, f.thumb, Corner.CAPSULE);
    if (f.moving) this.ctx.requestRepaint();
    return slider.value !== before;
  }

  /** Adds `toggle` and returns `true` when it flipped. */
  switch(toggle: Switch): boolean {
    const rect = this.allocate(Switch.size(toggle.scale));
    const id = this.nextId();
    const r = this.interact(id, rect.expand(4), 'drag');
    this.ctx.focusable(id, rect);
    const before = toggle.on;
    if (r.pressed && r.pointer) toggle.press(r.pointer.x);
    if (r.held && r.pointer) toggle.drag(r.pointer.x);
    if (r.released) toggle.release(r.pointer?.x ?? rect.center().x);
    if (r.focused && (this.ctx.takeKey('Space') || this.ctx.takeKey('Enter'))) toggle.toggle();
    const f = toggle.frame(rect, this.ctx.theme, this.surface, this.ctx.dt, this.ctx.pixelsPerPoint);
    const p = this.ctx.paint;
    p.fill(f.track, Corner.CAPSULE, f.offColor);
    p.fill(f.track, Corner.CAPSULE, f.onColor);
    p.addGlass(f.glass);
    this.focusRing(id, f.track, Corner.CAPSULE);
    if (f.moving) this.ctx.requestRepaint();
    return toggle.on !== before;
  }

  /** Adds `control` across the available width and returns `true` when the choice changed. */
  segmented(control: Segmented): boolean {
    const natural = control.size();
    const width = control.fit ? natural.x : this.dir.kind === 'vertical' ? this.maxRect.width() : natural.x;
    const rect = this.allocate(vec2(width, natural.y));
    const id = this.nextId();
    const r = this.interact(id, rect, 'drag');
    this.ctx.focusable(id, rect);
    const before = control.selected;
    if (r.pressed && r.pointer) control.press(r.pointer.x);
    if (r.held && r.pointer) control.drag(r.pointer.x);
    if (r.released) control.release(r.pointer?.x ?? rect.center().x);
    if (r.focused) {
      if (this.ctx.takeKey('ArrowRight')) control.nudge(1);
      if (this.ctx.takeKey('ArrowLeft')) control.nudge(-1);
    }
    const f = control.frame(rect, this.ctx.theme, this.surface, this.ctx.dt, this.ctx.pixelsPerPoint);
    const p = this.ctx.paint;
    const glyphs = p.glyphs;
    p.fill(f.track, Corner.CAPSULE, f.trackColor);
    // The quiet labels show outside the thumb, the loud ones inside it over the face, so the lens
    // bends the chosen label as it moves.
    if (glyphs) {
      p.withMask(p.addMask(f.thumb, Corner.CAPSULE, true), () => {
        f.cells.forEach((cell, i) => p.textCentered(cell, glyphs.layout(control.labels[i]!, { size: f.fontSize, weight: 500 }), f.quietColor));
      });
    }
    p.fill(f.thumb, Corner.CAPSULE, f.faceColor);
    if (glyphs) {
      p.withMask(p.addMask(f.thumb, Corner.CAPSULE), () => {
        f.cells.forEach((cell, i) => p.textCentered(cell, glyphs.layout(control.labels[i]!, { size: f.fontSize, weight: 600 }), f.loudColor, f.grow));
      });
    }
    p.addGlass(f.glass);
    this.focusRing(id, f.track, Corner.CAPSULE);
    if (f.moving) this.ctx.requestRepaint();
    return control.selected !== before;
  }

  /** Adds `bar` floating with its center at `center`, outside the layout. Returns `true` when the selection changed. */
  tabBar(bar: TabBar, center: Vec2): boolean {
    const id = this.nextId();
    const rect = Rect.fromCenterSize(center, bar.size()).snap(this.ctx.pixelsPerPoint);
    const r = this.interact(id, rect, 'drag');
    this.ctx.focusable(id, rect);
    const before = bar.selected;
    if (r.pressed && r.pointer) bar.down(r.pointer);
    if (r.held && r.pointer) bar.move(r.pointer);
    if (r.released && r.pointer) bar.up(r.pointer);
    if (r.focused) {
      if (this.ctx.takeKey('ArrowRight')) bar.nudge(1);
      if (this.ctx.takeKey('ArrowLeft')) bar.nudge(-1);
    }
    const f = bar.frame(center, this.ctx.theme, this.ctx.dt, this.ctx.pixelsPerPoint, this.ctx.adapter);
    drawTabBar(this.ctx.paint, bar, f);
    if (this.ctx.showsFocus(id)) this.ctx.paint.stroke(f.bar.bounds().expand(3.5), Corner.CAPSULE, 2.5, f.accent);
    if (f.moving) this.ctx.requestRepaint();
    return bar.selected !== before;
  }

  /**
   * Adds `area` across the available width and lays out what `f` adds in it, scrolled. A wheel
   * over it, a finger dragging it or its bar scroll it, and Tab scrolls a control into view.
   */
  scroll<R>(area: ScrollArea, f: (ui: Ui) => R): R {
    const ctx = this.ctx;
    const p = ctx.paint;
    const id = this.nextId();
    const view = this.allocate(vec2(this.availableWidth(), area.height ?? this.availableHeight()));
    const input = ctx.scrollArea(id, view, this.clip);
    const now = ctx.now();
    area.wheel(input.wheel.y, now);
    if (input.pressed && input.pointer) area.press(input.pointer.y, now);
    if (input.held && input.pointer) area.drag(input.pointer.y, now);
    if (input.released) area.release(now);

    // The bar from where it was last frame, so dragging it lands on what was drawn.
    const bar = this.scrollBar(area, view);
    const grab = bar && ctx.interact(`${id}/bar`, bar.hit, 'drag', this.clip);
    if (grab && bar && grab.pointer) {
      if (grab.pressed) area.barGrab = grab.pointer.y - bar.top;
      if (grab.held) area.jump(((grab.pointer.y - area.barGrab - bar.trackTop) / Math.max(bar.travel, 1)) * area.max(), now);
    }
    const f0 = area.frame(ctx.dt, now, ctx.theme.reduceMotion, !!grab && (grab.hovered || grab.held));

    const ppp = ctx.pixelsPerPoint;
    const shown = Math.round(f0.offset * ppp) / ppp;
    const oldClip = p.clip;
    const oldMask = p.mask;
    // Room on the sides for shadows and for glass that swells under a press.
    const sides = new Rect(vec2(view.min.x - 30, view.min.y), vec2(view.max.x + 30, view.max.y));
    p.clip = oldClip.intersect(sides);
    if (area.fade > 0 && f0.max > 0.5) {
      const edge = (o: number) => Math.min(Math.max(o / 24, 0), 1) * area.fade;
      p.mask = p.addMask(sides, Corner.radius(0), false, { top: edge(f0.offset), bottom: edge(f0.max - f0.offset) });
    }
    const pad = area.padding;
    const body = new Rect(vec2(view.min.x + pad.x, view.min.y - shown + pad.y), vec2(view.max.x - pad.x, view.min.y - shown + 1e5));
    const ui = new Ui(ctx, body, id, this.surface);
    ui.spacing = this.spacing;
    ui.clip = this.clip.intersect(view);
    const out = f(ui);
    p.clip = oldClip;
    p.mask = oldMask;

    const reveal = ctx.takeReveal();
    const top = view.min.y - shown;
    if (reveal && reveal.intersects(body)) area.reveal(reveal.min.y - top, reveal.max.y - top, 12, now);
    if (area.measure(view.height(), ui.used().max.y - top + pad.y)) ctx.requestRepaint();

    const drawn = this.scrollBar(area, view, f0.offset);
    if (drawn && f0.bar > 0.004) {
      const wide = 3 * f0.wide;
      const r = new Rect(vec2(view.max.x - BAR_INSET - BAR_WIDTH - wide, drawn.top), vec2(view.max.x - BAR_INSET, drawn.top + drawn.length));
      p.fill(r, Corner.CAPSULE, Color.black(0.38).lerp(Color.white(0.45), this.surface.darkness()).fade(f0.bar));
    }
    if (f0.moving) ctx.requestRepaint();
    else if (f0.bar > 0.004) ctx.requestRepaintAfter(BAR_REST);
    return out;
  }

  // Where the bar of `area` goes in `view`: shorter while the content stretches past an end.
  private scrollBar(area: ScrollArea, view: Rect, offset = area.offset) {
    const max = area.max();
    if (max <= 1) return null;
    const ends = barEnds(area.corner);
    const trackTop = view.min.y + ends;
    const track = view.height() - ends * 2;
    if (track < 8) return null;
    const full = Math.min(Math.max((view.height() / (max + view.height())) * track, Math.min(28, track)), track);
    const over = Math.abs(offset - Math.min(Math.max(offset, 0), max));
    const length = Math.max(full - over * 0.6, 12);
    const travel = track - length;
    const top = trackTop + travel * Math.min(Math.max(offset / max, 0), 1);
    const hit = new Rect(vec2(view.max.x - 14, top), vec2(view.max.x, top + length));
    return { top, length, trackTop, travel, hit };
  }

  /**
   * Draws `popup` growing out of `anchor` while it is open, with what `f` adds in it, on a popup
   * layer above everything else. Returns what `f` returned, or `undefined` while it is closed.
   */
  popup<R>(popup: Popup, anchor: Rect, f: (ui: Ui) => R): R | undefined {
    const ctx = this.ctx;
    const id = this.nextId();
    const fr = popup.frame(anchor, ctx.screen, ctx.theme, ctx.dt);
    if (!fr) return undefined;
    if (fr.moving) ctx.requestRepaint();
    const p = ctx.paint;
    return ctx.withLayer(ctx.layer(id, 'popup'), () => {
      // It floats free of the clip and fade of a scroll area it was opened from.
      const [oldClip, oldMask, oldOpacity] = [p.clip, p.mask, p.opacity];
      p.clip = Rect.EVERYTHING;
      p.mask = 0;
      // Blocks what is below it, between its items too.
      ctx.interact(`${id}/block`, fr.shape, 'hover');
      const glass = Glass.of(fr.shape, Corner.radius(fr.radius), fr.material).withPresence(fr.presence);
      const surface = backdropSurface(ctx.adapter.prepare(popup.key, glass, false));
      p.addGlass(glass);

      let out: R | undefined;
      if (popup.open || fr.show > 0.01) {
        p.clip = fr.shape.shrink(1);
        p.opacity = fr.show;
        const c = fr.content;
        const ui = new Ui(ctx, new Rect(c.min.add(vec2(8, 8)), vec2(c.max.x - 8, c.min.y + 1e5)), id, surface);
        ui.clip = fr.shape.shrink(1);
        ui.spacing = 2;
        out = f(ui);
        p.clip = Rect.EVERYTHING;
        p.opacity = 1;
        if (popup.measure(ui.used().height() + 16)) ctx.requestRepaint();
      }
      // The content comes into focus as the bubble forms. The blur fades with the bubble, so it never outlasts it.
      if (fr.blur >= 0.5 && fr.presence > 0.001) {
        p.addGlass(Glass.of(fr.shape.shrink(1), Corner.radius(Math.max(fr.radius - 1, 0)), Material.blur(fr.blur)).withPresence(fr.presence));
      }
      [p.clip, p.mask, p.opacity] = [oldClip, oldMask, oldOpacity];
      if (popup.settled() && (ctx.pressedOutside(fr.shape.union(anchor)) || ctx.takeKey('Escape'))) popup.open = false;
      return out;
    });
  }

  /**
   * Shows `text` in a small bubble above the control added last, once the pointer has rested on
   * it for {@link TOOLTIP_WAIT} seconds.
   */
  tooltip(text: string) {
    const ctx = this.ctx;
    const r = this.last;
    if (!text || !r?.hovered) return;
    const rested = ctx.hoveredFor(r.id) - TOOLTIP_WAIT;
    if (ctx.isPointerDown()) return;
    if (rested < 0) {
      ctx.requestRepaintAfter(-rested);
      return;
    }
    const t = Math.min(rested / 0.16, 1);
    if (t < 1) ctx.requestRepaint();
    const glyphs = ctx.paint.glyphs;
    if (!glyphs) return;
    const l = glyphs.layout(text, { size: 12, weight: 500 });
    const size = vec2(l.width + 22, l.height + 13);
    let cy = r.rect.min.y - 8 - size.y * 0.5;
    if (cy - size.y * 0.5 < 6) cy = r.rect.max.y + 8 + size.y * 0.5;
    const e = smoothstep(0, 1, t);
    const box = Rect.fromCenterSize(vec2(r.rect.center().x, cy), size).clampInside(ctx.screen.shrink(6)).scaleFromCenter(0.9 + 0.1 * e, 0.9 + 0.1 * e);
    const glass = Glass.of(box, Corner.CAPSULE, { ...ctx.theme.thick, shadowRadius: 14, shadowY: 5 }).withPresence(e);
    const surface = backdropSurface(ctx.adapter.prepare(TOOLTIP_KEY, glass, false));
    ctx.withLayer(ctx.layer('tooltip', 'tooltip'), () => {
      const p = ctx.paint;
      const [oldClip, oldMask] = [p.clip, p.mask];
      p.clip = Rect.EVERYTHING;
      p.mask = 0;
      p.addGlass(glass);
      p.textCentered(box, l, surface.textColor().fade(e));
      [p.clip, p.mask] = [oldClip, oldMask];
    });
  }

  /** `icon` `size` points large, in the surface's text color unless `color` is given. */
  icon(icon: Icon, size: number, color?: Color): Rect {
    const r = this.allocate(vec2(size, size));
    this.ctx.paint.icon(r.center(), size, icon, color ?? this.surface.textColor());
    return r;
  }

  /** A ring around `rect` while the control `id` has keyboard focus. */
  focusRing(id: string, rect: Rect, corner: Corner) {
    if (this.ctx.showsFocus(id)) this.ctx.paint.stroke(rect.expand(3.5), corner, 2.5, this.ctx.theme.accent.alpha(0.85));
  }
}
