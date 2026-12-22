/**
 * Layout and controls, ported from rust-glass's Ui. A Ui places what is added to it in a column
 * or a row with the theme's spacing, on whole pixels, and draws the controls into the context's
 * paint list. Controls are the retained widgets of this library: pass the same object every
 * frame and it keeps its state, while the Ui routes input to it.
 *
 * Rows and columns size themselves from what they held in the last frame, as rust-glass's do, so
 * a row that changes size settles one frame later.
 */
import { backdropSurface, newKey } from '../adapt.js';
import { tuning, Tuning } from '../animation.js';
import { Color } from '../color.js';
import { lerp, Rect, smoothstep, Vec2, vec2 } from '../geometry.js';
import { Corner, Glass, Material } from '../material.js';
import { Surface } from '../theme.js';
import { applyPress } from '../widgets/press.js';
import { WINDOW_BAR } from '../widgets/window.js';
import { Button, buttonContent } from '../widgets/button.js';
import { graphemeStops } from '../widgets/text-field.js';
import { lineOf, wrap } from '../widgets/text-area.js';
import { CHECK_BOX, CHECK_GAP, CHECK_ROW } from '../widgets/checkbox.js';
import { popupPresence } from '../widgets/popup.js';
import { drawGauge, drawSpinner } from '../widgets/progress.js';
import { BAR_INSET, BAR_REST, BAR_WIDTH, barEnds } from '../widgets/scroll.js';
import { Slider } from '../widgets/slider.js';
import { Switch } from '../widgets/switch.js';
import { drawTabBar } from '../widgets/tab-bar.js';
// Tooltips show one at a time, so they share one key for backdrop adaptation.
const TOOLTIP_KEY = newKey();
const MENU_ITEM_HEIGHT = 36;
const MENU_ITEM_CORNER = Corner.radius(14);
const AREA_RADIUS = 18;
// Room around the text of a text area.
const AREA_PAD = vec2(14, 10);
/** Seconds the pointer rests on a control before its tooltip shows. */
export const TOOLTIP_WAIT = 0.45;
function lowerBound(rows, index) {
    let lo = 0;
    let hi = rows.length;
    while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (rows[mid] < index)
            lo = mid + 1;
        else
            hi = mid;
    }
    return lo;
}
export class Ui {
    ctx;
    id;
    /** Where content may go. */
    maxRect;
    /** Colors of text and fills drawn here: on the window background, or on glass. */
    surface;
    spacing;
    /** Where items narrower than a column go in it. */
    align = 'start';
    /** Controls outside it take no input, as in a scroll area. */
    clip = Rect.EVERYTHING;
    dir;
    cursor;
    content;
    auto = 0;
    // Text has ids of its own, so text that shows only now and then does not move the controls'.
    texts = 0;
    first = true;
    last = null;
    pendingName = null;
    menuContext = null;
    constructor(ctx, maxRect, id = 'ui', surface, dir = { kind: 'vertical' }) {
        this.ctx = ctx;
        this.id = id;
        this.maxRect = maxRect;
        this.surface = surface ?? Surface.content(ctx.theme.dark);
        this.spacing = ctx.theme.spacing;
        this.dir = dir;
        this.cursor = maxRect.min;
        this.content = Rect.fromMinSize(maxRect.min, vec2(0, 0));
    }
    /**
     * Names the next control for screen readers, for a control that shows no label of its own, such
     * as a slider under a heading: `ui.name('Volume').slider(volume)`.
     */
    name(label) {
        this.pendingName = label;
        return this;
    }
    /** Describes control `id` for screen readers, by the name given to {@link Ui.name} if there is one. */
    describe(id, rect, info) {
        this.ctx.describe(id, rect, this.pendingName === null ? info : { ...info, label: this.pendingName });
        this.pendingName = null;
    }
    /** An id for the next control, stable as long as the layout adds the same things in the same order. */
    nextId() {
        return `${this.id}/${++this.auto}`;
    }
    availableWidth() {
        return Math.max(this.maxRect.max.x - this.cursor.x, 0);
    }
    availableHeight() {
        return Math.max(this.maxRect.max.y - this.cursor.y, 0);
    }
    /** The rectangle the content took so far. */
    used() {
        return this.content;
    }
    /** Takes room for an item of `size` after the last one, and returns where it goes. */
    allocate(size) {
        const gap = this.first ? 0 : this.spacing;
        this.first = false;
        let r;
        if (this.dir.kind === 'vertical') {
            this.cursor = vec2(this.cursor.x, this.cursor.y + gap);
            const free = Math.max(this.maxRect.width() - size.x, 0);
            const x = this.maxRect.min.x + (this.align === 'center' ? free * 0.5 : this.align === 'end' ? free : 0);
            r = Rect.fromMinSize(vec2(x, this.cursor.y), size);
            this.cursor = vec2(this.cursor.x, this.cursor.y + size.y);
        }
        else {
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
    space(amount) {
        if (this.dir.kind === 'vertical')
            this.cursor = vec2(this.cursor.x, this.cursor.y + amount);
        else
            this.cursor = vec2(this.cursor.x + amount, this.cursor.y);
        this.content = this.content.union(Rect.fromMinSize(this.cursor, vec2(0, 0)));
    }
    /** Lays out what `f` adds in a row, aligned in the available width. */
    horizontal(f, align = 'start') {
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
    vertical(width, f) {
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
    interact(id, rect, sense, text) {
        this.last = this.ctx.interact(id, rect, sense, this.clip, text);
        return this.last;
    }
    /** How the control added last was used, as for {@link Ui.tooltip}. */
    lastResponse() {
        return this.last;
    }
    /** Text in the body size and the surface's text color. */
    label(text, style = {}, color) {
        const glyphs = this.ctx.paint.glyphs;
        const st = { size: this.ctx.theme.bodySize, ...style };
        const l = glyphs?.layout(text, st);
        const r = this.allocate(l ? vec2(l.width, l.height) : vec2(0, st.size));
        if (l)
            this.ctx.paint.text(r.min, l, color ?? this.surface.textColor());
        this.ctx.describe(`${this.id}/text${++this.texts}`, r, { role: 'text', label: text });
        return r;
    }
    /** Less important text. */
    secondary(text) {
        return this.label(text, {}, this.surface.secondaryColor());
    }
    /** Semibold text. */
    strong(text) {
        return this.label(text, { weight: 600 });
    }
    /** Adds `button` and returns `true` when it was clicked. */
    button(button) {
        return this.drawButton(button, 1).clicked;
    }
    /**
     * Adds `button`, which opens `popup` as a menu of what `f` adds, such as {@link Ui.menuItem}s.
     * The button's glass turns into the menu and the menu flows back into it. Set `popup.open` to
     * `false` when an item is chosen. Returns what `f` returned, or `undefined` while it is closed.
     */
    menuButton(button, popup, f) {
        const b = this.drawButton(button, 1 - popupPresence(popup.progress()), popup.open);
        if (b.clicked)
            popup.open = true;
        return this.popup(popup, b.rect, f);
    }
    /** Adds a row of a menu across the available width and returns `true` when it was chosen. */
    menuItem(label, options = {}) {
        const role = options.checked === undefined ? 'menuitem' : 'menuitemcheckbox';
        const mc = this.menuContext;
        if (!mc)
            return this.drawMenuRow(label, options, role, this.nextId(), true, false).clicked;
        const index = mc.itemIds.length;
        const id = this.nextId();
        mc.itemIds.push(id);
        const active = mc.open && index === mc.highlighted;
        const inTabOrder = mc.open && (active || (mc.highlighted < 0 && index === 0));
        const r = this.drawMenuRow(label, options, role, id, inTabOrder, active);
        mc.bounds = mc.bounds.union(r.rect);
        if (mc.open && mc.pointerMoved && r.hovered)
            mc.setHighlight(index);
        if (mc.open && mc.focusIndex === index)
            this.ctx.setFocus(id, true);
        const picked = mc.open && (r.clicked || mc.enterIndex === index);
        if (picked)
            mc.picked = true;
        return picked;
    }
    /** Thin horizontal divider across the available width, as between sections of a menu. */
    separator() {
        const rect = this.allocate(vec2(this.availableWidth(), 9));
        const y = rect.center().y;
        this.ctx.paint.line(vec2(rect.min.x + 10, y), vec2(rect.max.x - 10, y), 1, this.surface.separatorColor());
        return rect;
    }
    // Shared menu row used by both `menuItem` and `select` options.
    drawMenuRow(label, options, role, id, inTabOrder, highlighted) {
        const ctx = this.ctx;
        const rect = this.allocate(vec2(this.availableWidth(), MENU_ITEM_HEIGHT));
        const r = this.interact(id, rect, 'click');
        if (inTabOrder)
            ctx.focusable(id, rect);
        this.describe(id, rect, { role, label, checked: options.checked });
        const hover = ctx.animate(id, r.hovered || highlighted ? 1 : 0, Tuning.SNAP);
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
        return r;
    }
    // Draws `button` with its surface and label at opacity `fade`, so a menu button can hand its
    // glass over to its menu. Returns where its surface was drawn.
    drawButton(button, fade, expanded, overrideRect) {
        this.ctx.claim(button, 'Button');
        const glyphs = this.ctx.paint.glyphs;
        const measure = (label, size) => glyphs?.layout(label, { size, weight: 600 }).width ?? 0;
        const rect = overrideRect ?? this.allocate(button.measure(this.ctx.theme, measure));
        const id = this.nextId();
        const r = this.interact(id, rect, 'click');
        this.ctx.focusable(id, rect);
        this.describe(id, rect, { role: 'button', label: button.label || (button.icon ?? ''), expanded });
        if (r.pointer)
            button.pointer(r.pointer);
        if (r.pressed && r.pointer)
            button.press(r.pointer);
        if (r.released && r.pointer)
            button.release(r.pointer);
        const f = this.paintButton(button, rect, fade);
        this.focusRing(id, f.rect, f.corner);
        return { clicked: r.clicked, rect: f.rect };
    }
    paintButton(button, rect, fade, enabled = true) {
        const glyphs = this.ctx.paint.glyphs;
        const f = button.frame(rect, this.ctx.theme, this.surface, this.ctx.dt, this.ctx.adapter, enabled);
        const p = this.ctx.paint;
        for (const c of f.fills)
            p.fill(f.rect, f.corner, c.fade(fade));
        if (f.glass)
            p.addGlass(f.glass.withPresence(f.glass.presence * fade));
        const color = f.labelColor.fade(fade);
        const label = button.label && glyphs ? glyphs.layout(button.label, { size: f.fontSize, weight: 600 }) : null;
        const at = buttonContent(f, label?.width ?? 0);
        if (f.icon)
            p.icon(at.iconCenter, f.iconSize * f.labelScale, f.icon, color);
        if (label)
            p.textCentered(Rect.fromCenterSize(at.labelCenter, vec2(label.width, label.height)), label, color, f.labelScale);
        if (f.moving)
            this.ctx.requestRepaint();
        return f;
    }
    /** Adds `box` with its label and returns `true` when it flipped. */
    checkbox(box) {
        this.ctx.claim(box, 'Checkbox');
        const before = box.on;
        this.checkRow(box.label, { role: 'checkbox', label: box.label, checked: box.on }, (r, rect) => {
            if (r.pointer)
                box.pointer(r.pointer, r.hovered);
            if (r.pressed && r.pointer)
                box.press(r.pointer);
            if (r.released && r.pointer)
                box.release(r.pointer, r.hovered);
            if (r.clicked)
                box.toggle();
            return box.frame(rect, this.ctx.theme, this.surface, this.ctx.dt, this.ctx.adapter);
        });
        return box.on !== before;
    }
    /** Adds the buttons of `group` in a column and returns `true` when the choice changed. */
    radios(group) {
        this.ctx.claim(group, 'RadioGroup');
        const before = group.selected;
        const name = this.pendingName;
        this.pendingName = null;
        const rows = [];
        this.vertical(this.availableWidth(), col => {
            col.spacing = 4;
            group.labels.forEach((label, i) => {
                rows.push(col.checkRow(label, { role: 'radio', label, checked: group.selected === i }, (r, rect) => {
                    if (r.pointer)
                        group.pointer(i, r.pointer, r.hovered);
                    if (r.pressed && r.pointer)
                        group.press(i, r.pointer);
                    if (r.released && r.pointer)
                        group.release(i, r.pointer, r.hovered);
                    if (r.clicked)
                        group.selected = i;
                    return group.frame(i, rect, this.ctx.theme, col.surface, this.ctx.dt, this.ctx.adapter);
                }));
            });
        });
        if (name && rows.length) {
            const area = new Rect(rows[0].rect.min, rows[rows.length - 1].rect.max);
            this.ctx.describe(`${rows[0].id}/group`, area, { role: 'radiogroup', label: name, owns: rows.map(r => r.id) });
        }
        return group.selected !== before;
    }
    // A box and its label in a row, clickable as a whole; `step` routes input and steps the box.
    checkRow(label, info, step) {
        const ctx = this.ctx;
        const glyphs = ctx.paint.glyphs;
        const l = glyphs?.layout(label, { size: ctx.theme.bodySize }) ?? null;
        const rect = this.allocate(vec2(CHECK_BOX + CHECK_GAP + (l?.width ?? 0), CHECK_ROW));
        const id = this.nextId();
        const r = this.interact(id, rect, 'click');
        ctx.focusable(id, rect);
        this.describe(id, rect, info);
        const f = step(r, rect);
        const p = ctx.paint;
        if (f.fill)
            p.fill(f.box, f.corner, f.fill);
        if (f.glass)
            p.addGlass(f.glass);
        for (const [a, b] of f.tick)
            p.line(a, b, 2.3, Color.WHITE);
        if (f.dot && f.dotAlpha > 0.004)
            p.fill(f.dot, Corner.CAPSULE, Color.white(f.dotAlpha));
        if (l)
            p.text(vec2(rect.min.x + CHECK_BOX + CHECK_GAP, rect.center().y - l.height * 0.5), l, this.surface.textColor());
        this.focusRing(id, f.box, f.corner);
        if (f.moving)
            ctx.requestRepaint();
        return { id, rect };
    }
    /** Reserves the expanded layout and returns the chosen action index, or `null`. */
    splitButton(button) {
        this.ctx.claim(button, 'SplitButton');
        return button.show(this);
    }
    /**
     * Adds `group` and returns the index of the button clicked this frame, or `null`. Each button
     * shows its label as a tooltip.
     */
    buttonGroup(group) {
        this.ctx.claim(group, 'ButtonGroup');
        const ctx = this.ctx;
        const theme = ctx.theme;
        const h = theme.controlHeight + 4;
        const cell = h + 4;
        const rect = this.allocate(vec2(cell * group.items.length, h));
        const id = this.nextId();
        let clicked = null;
        let bar = rect;
        let press = 0;
        let glow = null;
        let moving = false;
        const cells = group.items.map((item, i) => {
            const r = Rect.fromMinSize(vec2(rect.min.x + cell * i, rect.min.y), vec2(cell, h));
            const res = this.interact(`${id}/${i}`, r, 'click');
            ctx.focusable(res.id, r);
            this.describe(res.id, r, { role: 'button', label: item.label });
            const effect = group.presses[i];
            if (res.pointer)
                effect.move(res.pointer, res.hovered);
            if (res.pressed && res.pointer)
                effect.down(res.pointer);
            if (res.released)
                effect.up();
            if (res.clicked)
                clicked = i;
            this.tooltip(item.label);
            const g = effect.frame(r, theme, ctx.dt);
            press = Math.max(press, g.amount);
            // The whole bar swells around the pressed button.
            if (Math.abs(g.amount) > 0.001)
                bar = bar.union(new Rect(vec2(g.rect.min.x, g.rect.min.y + 1), vec2(g.rect.max.x, g.rect.max.y - 1)));
            if (g.glow && (!glow || g.glow.strength > glow.strength))
                glow = g.glow;
            moving ||= g.moving;
            return { r, g, id: res.id };
        });
        const glass = Glass.of(bar, Corner.CAPSULE, theme.regular);
        const surface = backdropSurface(ctx.adapter.prepare(group.key, glass, true));
        glass.brightness = 0.02 * press;
        glass.glowAt = glow;
        const p = ctx.paint;
        p.addGlass(glass);
        cells.forEach(({ r, g, id: cellId }, i) => {
            p.fill(r.shrink(4), Corner.CAPSULE, surface.fillColor().fade(g.hover * 0.8));
            p.icon(g.rect.center(), 18 * g.scale, group.items[i].icon, surface.textColor());
            this.focusRing(cellId, r.shrink(2), Corner.CAPSULE);
        });
        if (moving)
            ctx.requestRepaint();
        return clicked;
    }
    /**
     * Adds a bar filled to `value`, from 0 to 1: a flat capsule on a quiet track, as on iOS, not
     * glass. It eases to a new value.
     */
    progress(value, options = {}) {
        const ctx = this.ctx;
        const height = options.height ?? 6;
        const rect = this.allocate(vec2(Math.min(Math.max(this.availableWidth(), 60), 460), height));
        const id = this.nextId();
        const shown = Math.min(Math.max(value, 0), 1);
        this.describe(id, rect, { role: 'progressbar', label: '', value: shown, min: 0, max: 1 });
        const v = ctx.animate(id, shown, tuning(0.5, 1));
        const p = ctx.paint;
        p.fill(rect, Corner.CAPSULE, options.track ?? this.surface.strongFillColor());
        if (v > 0.0005) {
            // Below the height of the bar the fill shrinks into a dot rather than squashing its round ends.
            const w = rect.width() * v;
            const h = Math.min(height, Math.max(w, height * 0.5));
            p.fill(Rect.fromMinSize(vec2(rect.min.x, rect.center().y - h * 0.5), vec2(Math.max(w, h), h)), Corner.CAPSULE, options.tint ?? ctx.theme.accent);
        }
        return rect;
    }
    /** A clockwise meter from 0 to 1. Use `ui.name('Battery')` to name a numeric label. */
    gauge(value, label, options = {}) {
        const size = Math.max(4, options.size ?? 64);
        const bounds = this.allocate(vec2(size, size));
        const id = this.nextId();
        const target = Number.isNaN(value) ? 0 : Math.min(Math.max(value, 0), 1);
        this.describe(id, bounds, { role: 'meter', label: label || 'Gauge', value: target, min: 0, max: 1 });
        const shown = this.ctx.animate(`${id}/gauge`, target, this.ctx.theme.reduceMotion ? null : tuning(0.6, 0.85));
        drawGauge(this.ctx.paint, this.surface, bounds, shown, label, options);
        return bounds;
    }
    /** Indeterminate progress. Use `ui.name('Loading messages')` to describe the task. */
    spinner(options = {}) {
        const size = Math.max(1, options.size ?? 24);
        const bounds = this.allocate(vec2(size, size));
        this.describe(this.nextId(), bounds, { role: 'progressbar', label: 'Loading' });
        const ctx = this.ctx;
        if (bounds.intersect(this.clip).intersect(ctx.paint.clip).intersect(ctx.screen).isPositive()) {
            drawSpinner(ctx.paint, this.surface, bounds, ctx.theme.reduceMotion ? 0 : ctx.now());
            if (!ctx.theme.reduceMotion)
                ctx.requestRepaint();
        }
        return bounds;
    }
    /** Text in the accent color that is underlined under the pointer. Returns `true` when it was clicked. */
    link(label) {
        const ctx = this.ctx;
        const glyphs = ctx.paint.glyphs;
        const l = glyphs?.layout(label, { size: ctx.theme.bodySize, weight: 500 }) ?? null;
        const rect = this.allocate(vec2(l?.width ?? 0, l?.height ?? ctx.theme.bodySize));
        const id = this.nextId();
        const r = this.interact(id, rect, 'click');
        ctx.focusable(id, rect);
        this.describe(id, rect, { role: 'link', label });
        const under = ctx.animate(id, r.hovered ? 1 : 0, Tuning.SNAP);
        const c = ctx.theme.accent;
        const p = ctx.paint;
        if (l)
            p.text(rect.min, l, c);
        const y = rect.max.y - 1;
        if (under > 0.004)
            p.line(vec2(rect.min.x, y), vec2(rect.min.x + rect.width() * under, y), 1.2, c.fade(under));
        this.focusRing(id, rect.expand(2), Corner.radius(4));
        return r.clicked;
    }
    /**
     * Adds `field`, a single line of editable text. Returns whether its text changed this frame,
     * and whether Enter was pressed in it.
     */
    textField(field) {
        this.ctx.claim(field, 'TextField');
        const ctx = this.ctx;
        const theme = ctx.theme;
        const p = ctx.paint;
        const glyphs = p.glyphs;
        const rect = this.allocate(vec2(field.width ?? Math.min(Math.max(this.availableWidth(), 80), 420), theme.controlHeight));
        const id = this.nextId();
        const r = this.interact(id, rect, 'drag', field.password ? 'password' : 'line');
        ctx.focusable(id, rect);
        this.describe(id, rect, { role: 'textbox', label: field.placeholder, text: field.password ? '' : field.text });
        const now = ctx.now();
        const before = { text: field.text, anchor: field.anchor, caret: field.caret };
        if (r.pressed)
            ctx.setFocus(id);
        let focused = r.focused || r.pressed;
        this.takeTyping(id, field, focused);
        const showClear = field.clearButton && field.text.length > 0;
        const inner = new Rect(vec2(rect.min.x + 14 + (field.icon ? 22 : 0), rect.min.y), vec2(rect.max.x - (showClear ? 34 : 14), rect.max.y));
        const style = { size: theme.bodySize };
        const stops = graphemeStops(field.text);
        const shown = field.password ? '\u2022'.repeat(stops.length - 1) : field.text;
        // A password shows one dot per character, so its offsets count characters.
        const xOf = (i) => (glyphs ? glyphs.layout(shown.slice(0, field.password ? stops.indexOf(i) : i), style).width : 0);
        const indexAt = (x) => {
            let best = 0;
            let distance = Infinity;
            for (const stop of stops) {
                const d = Math.abs(xOf(stop) - x);
                if (d < distance)
                    [best, distance] = [stop, d];
            }
            return best;
        };
        // Mapped with the scroll that was drawn, so a press lands where the text was seen. The anchor
        // is where the press began, which the pointer may have left within the same frame.
        const textX = inner.min.x - field.scroll;
        // A double press on a password selects all of it, as its words are hidden.
        const presses = field.password && ctx.pressCount() > 1 ? 3 : ctx.pressCount();
        if (r.pressed)
            field.press(indexAt(ctx.pressOrigin().x - textX), presses);
        if (r.pointer && (r.pressed || r.held))
            field.drag(indexAt(r.pointer.x - textX));
        let submitted = false;
        if (focused) {
            if (ctx.takeKey('Enter'))
                submitted = true;
            if (ctx.takeKey('Escape')) {
                ctx.setFocus(null);
                focused = false;
            }
        }
        const surface = this.textSurface(id, rect, Corner.CAPSULE, field.key, r.hovered);
        if (field.icon)
            p.icon(vec2(rect.min.x + 22, rect.center().y), 16, field.icon, surface.secondaryColor());
        if (showClear) {
            const c = vec2(rect.max.x - 19, rect.center().y);
            const box = Rect.fromCenterSize(c, vec2(20, 20));
            if (this.interact(`${id}/clear`, box, 'click').clicked) {
                field.text = '';
                field.anchor = field.caret = 0;
                ctx.setFocus(id);
                focused = true;
            }
            p.fill(box.shrink(1.5), Corner.CAPSULE, surface.tertiaryColor());
            p.icon(c, 12, 'Close', surface.darkness() > 0.5 ? Color.BLACK : Color.WHITE);
        }
        const [start, end] = field.selection();
        const caretX = xOf(field.caret);
        const view = inner.width();
        // Keeps the caret in view, and no empty room after the end of a long text.
        if (caretX - field.scroll > view - 2)
            field.scroll = caretX - view + 2;
        if (caretX < field.scroll)
            field.scroll = caretX;
        field.scroll = Math.min(Math.max(field.scroll, 0), Math.max(xOf(field.text.length) - view + 2, 0));
        if (field.text !== before.text || field.caret !== before.caret || field.anchor !== before.anchor)
            field.blink = now;
        const f = ctx.animate(`${id}/focus`, focused ? 1 : 0, Tuning.SMOOTH);
        const lineHeight = glyphs?.layout('Hg', style).height ?? theme.bodySize;
        const origin = vec2(inner.min.x - field.scroll, rect.center().y - lineHeight * 0.5);
        const oldClip = p.clip;
        p.clip = oldClip.intersect(inner.expand(2));
        const accent = theme.accent;
        if (start !== end && f > 0.01) {
            const x0 = xOf(start);
            p.fill(new Rect(vec2(origin.x + x0, origin.y), vec2(origin.x + xOf(end), origin.y + lineHeight)), Corner.radius(3), accent.alpha(0.3 * f));
        }
        if (glyphs) {
            if (!field.text && field.placeholder)
                p.text(origin, glyphs.layout(field.placeholder, style), surface.tertiaryColor());
            else
                p.text(origin, glyphs.layout(shown, style), surface.textColor());
        }
        const caret = new Rect(vec2(origin.x + caretX - 1, origin.y + 1), vec2(origin.x + caretX + 1, origin.y + lineHeight - 1));
        if (focused)
            this.textCaret(id, field, caret, r.held, field.password ? 'password' : 'line');
        p.clip = oldClip;
        if (f > 0.01)
            p.stroke(rect.expand(2), Corner.CAPSULE, 2, accent.alpha(0.55 * Math.min(f, 1)));
        return { changed: field.text !== before.text, submitted };
    }
    /**
     * Adds `area`, a text field for several lines that wraps its text, and returns `true` when the
     * text changed. Enter starts a new line.
     */
    textArea(area) {
        this.ctx.claim(area, 'TextArea');
        const ctx = this.ctx;
        const theme = ctx.theme;
        const p = ctx.paint;
        const glyphs = p.glyphs;
        const style = { size: theme.bodySize };
        const measure = (s) => (glyphs ? glyphs.layout(s, style).width : 0);
        const glyphHeight = glyphs?.layout('Hg', style).height ?? theme.bodySize;
        const lineHeight = Math.ceil(glyphHeight * 1.1);
        const width = area.width ?? Math.min(Math.max(this.availableWidth(), 120), 560);
        const textWidth = width - AREA_PAD.x * 2;
        const id = this.nextId();
        // Sized from the text before this frame's typing, which shows a frame later as it grows.
        const shown = area.text ? area.wrap(textWidth, measure).length : wrap(area.placeholder, textWidth, measure).length;
        const rows = Math.min(Math.max(shown, area.lines), area.maxLines);
        const rect = this.allocate(vec2(width, ctx.animate(`${id}/height`, rows * lineHeight + AREA_PAD.y * 2, Tuning.SMOOTH)));
        const r = this.interact(id, rect, 'drag', 'lines');
        // Registered after the control, so a finger scrolls the lines while a mouse selects them.
        const finger = ctx.scrollArea(`${id}/scroll`, rect, this.clip);
        ctx.focusable(id, rect);
        this.describe(id, rect, { role: 'textbox', label: area.placeholder, text: area.text, multiline: true });
        const now = ctx.now();
        const before = { text: area.text, anchor: area.anchor, caret: area.caret };
        if (r.pressed || finger.pressed)
            ctx.setFocus(id);
        let focused = r.focused || r.pressed || finger.pressed;
        this.takeTyping(id, area, focused);
        const lines = area.wrap(textWidth, measure);
        const scroller = area.scroller;
        scroller.wheel(finger.wheel.y, now);
        if (finger.pressed && finger.pointer)
            scroller.press(finger.pointer.y, now);
        if (finger.held && finger.pointer)
            scroller.drag(finger.pointer.y, now);
        if (finger.released)
            scroller.release(now);
        const sf = scroller.frame(ctx.dt, now, theme.reduceMotion, false);
        const ppp = ctx.pixelsPerPoint;
        const top = rect.min.y + AREA_PAD.y - Math.round(sf.offset * ppp) / ppp;
        const left = rect.min.x + AREA_PAD.x;
        const text = () => area.text;
        // A wrapped line ends where the next begins, which draws on the next line, so its caret
        // stops before the space it wrapped after.
        const lastStop = (n) => {
            const l = lines[n];
            const wrapped = n < lines.length - 1 && lines[n + 1].start === l.end;
            if (!wrapped)
                return l.end;
            const stops = graphemeStops(text().slice(l.start, l.end));
            return l.start + stops[stops.length - 2];
        };
        const xOf = (i) => measure(text().slice(lines[lineOf(lines, i)].start, i));
        const indexInLine = (n, x) => {
            const l = lines[n];
            let best = l.start;
            let distance = Infinity;
            for (const s of graphemeStops(text().slice(l.start, lastStop(n)))) {
                const d = Math.abs(measure(text().slice(l.start, l.start + s)) - x);
                if (d < distance)
                    [best, distance] = [l.start + s, d];
            }
            return best;
        };
        const indexAt = (at) => {
            const n = Math.min(Math.max(Math.floor((at.y - top) / lineHeight), 0), lines.length - 1);
            return indexInLine(n, at.x - left);
        };
        if (r.pressed)
            area.press(indexAt(ctx.pressOrigin()), ctx.pressCount());
        if (r.pointer && (r.pressed || r.held))
            area.drag(indexAt(r.pointer));
        // A finger that lifts where it went down taps the caret into place; one that moved scrolled.
        if (finger.released && finger.pointer && finger.pointer.sub(ctx.pressOrigin()).length() < 8)
            area.press(indexAt(finger.pointer), 1);
        let vertical = false;
        if (focused) {
            if (ctx.takeKey('Escape')) {
                ctx.setFocus(null);
                focused = false;
            }
            const move = (i, shift) => {
                area.caret = i;
                if (!shift)
                    area.anchor = i;
            };
            for (const [key, step] of [['ArrowUp', -1], ['ArrowDown', 1]]) {
                for (let k = ctx.takeKeyPress(key); k; k = ctx.takeKeyPress(key)) {
                    const to = lineOf(lines, area.caret) + step;
                    area.goal ??= xOf(area.caret);
                    move(to < 0 ? 0 : to >= lines.length ? area.text.length : indexInLine(to, area.goal), k.shift);
                    vertical = true;
                }
            }
            for (let k = ctx.takeKeyPress('Home'); k; k = ctx.takeKeyPress('Home'))
                move(lines[lineOf(lines, area.caret)].start, k.shift);
            for (let k = ctx.takeKeyPress('End'); k; k = ctx.takeKeyPress('End'))
                move(lastStop(lineOf(lines, area.caret)), k.shift);
        }
        const changed = area.text !== before.text || area.caret !== before.caret || area.anchor !== before.anchor;
        if (changed) {
            area.blink = now;
            if (!vertical)
                area.goal = null;
        }
        const caretLine = lineOf(lines, area.caret);
        if (scroller.measure(rect.height(), lines.length * lineHeight + AREA_PAD.y * 2))
            ctx.requestRepaint();
        if (changed)
            scroller.reveal(caretLine * lineHeight, (caretLine + 1) * lineHeight + AREA_PAD.y * 2, 0, now);
        const corner = Corner.radius(AREA_RADIUS);
        const surface = this.textSurface(id, rect, corner, area.key, r.hovered);
        const f = ctx.animate(`${id}/focus`, focused ? 1 : 0, Tuning.SMOOTH);
        const oldClip = p.clip;
        p.clip = oldClip.intersect(rect.shrink(1));
        const accent = theme.accent;
        const [start, end] = area.selection();
        const inset = (lineHeight - glyphHeight) / 2;
        const first = Math.max(Math.floor((rect.min.y - top) / lineHeight), 0);
        const last = Math.min(Math.floor((rect.max.y - top) / lineHeight), lines.length - 1);
        for (let n = first; n <= last; n++) {
            const l = lines[n];
            const y = top + n * lineHeight;
            // A selection that runs on past a line break shows a little of it, so the break reads as selected.
            const pastBreak = end > l.end && n < lines.length - 1 && lines[n + 1].start > l.end ? 6 : 0;
            const a = Math.max(start, l.start);
            const b = Math.min(end, l.end);
            if (start !== end && f > 0.01 && (b > a || (pastBreak && a <= l.end))) {
                const x0 = left + measure(area.text.slice(l.start, a));
                const x1 = left + measure(area.text.slice(l.start, b)) + pastBreak;
                p.fill(new Rect(vec2(x0, y), vec2(x1, y + lineHeight)), Corner.radius(3), accent.alpha(0.3 * f));
            }
            if (glyphs && l.end > l.start)
                p.text(vec2(left, y + inset), glyphs.layout(area.text.slice(l.start, l.end), style), surface.textColor());
        }
        if (glyphs && !area.text && area.placeholder) {
            wrap(area.placeholder, textWidth, measure).forEach((l, n) => p.text(vec2(left, top + n * lineHeight + inset), glyphs.layout(area.placeholder.slice(l.start, l.end), style), surface.tertiaryColor()));
        }
        const cx = left + xOf(area.caret);
        const cy = top + caretLine * lineHeight + inset;
        const caret = new Rect(vec2(cx - 1, cy + 1), vec2(cx + 1, cy + glyphHeight - 1));
        if (focused)
            this.textCaret(id, area, caret, r.held, 'lines');
        p.clip = oldClip;
        this.drawScrollBar(scroller, rect, sf);
        if (f > 0.01)
            p.stroke(rect.expand(2), Corner.radius(AREA_RADIUS + 2), 2, accent.alpha(0.55 * Math.min(f, 1)));
        return area.text !== before.text;
    }
    // Takes what was typed into the focused text control `id`. Also keeps the selection inside
    // text that the app changed.
    takeTyping(id, text, focused) {
        const typed = focused ? this.ctx.takeTextInput(id) : null;
        if (typed) {
            text.text = typed.value;
            text.anchor = typed.anchor;
            text.caret = typed.caret;
        }
        text.select(text.anchor, text.caret);
    }
    // What a text control sits on: glass over content, a fill that brightens under the pointer on glass.
    textSurface(id, rect, corner, key, hovered) {
        const ctx = this.ctx;
        const hover = ctx.animate(`${id}/hover`, hovered ? 1 : 0, Tuning.SNAP);
        if (this.surface.isGlass) {
            ctx.paint.fill(rect, corner, this.surface.fillColor().fade(1 + 0.4 * hover));
            return this.surface;
        }
        const g = Glass.of(rect, corner, { ...ctx.theme.regular, blur: Math.max(ctx.theme.regular.blur, 4) });
        const surface = backdropSurface(ctx.adapter.prepare(key, g, true));
        ctx.paint.addGlass(g);
        return surface;
    }
    // The caret of the focused text control `id`, solid while typing and then blinking, with a
    // frame asked for each blink only. Also hands the text to the text host.
    textCaret(id, text, caret, held, kind) {
        const ctx = this.ctx;
        const phase = (ctx.now() - text.blink) % 1.06;
        if (text.anchor === text.caret && phase < 0.56)
            ctx.paint.fill(caret, Corner.radius(1), ctx.theme.accent);
        if (held)
            ctx.requestRepaint();
        else
            ctx.requestRepaintAfter(phase < 0.56 ? 0.56 - phase : 1.06 - phase);
        ctx.editText(id, text.text, text.anchor, text.caret, caret, kind);
    }
    // Describes the parts of a control that picks one of `labels`, side by side in `rect`, and
    // picks the one a screen reader clicks.
    describeParts(id, rect, labels, pick, selected, role = 'radio') {
        // A name given to the whole labels a group that holds the parts.
        const name = this.pendingName;
        this.pendingName = null;
        labels.forEach((_, i) => {
            if (this.ctx.takeAccessClick(`${id}#${i}`))
                pick(i);
        });
        if (name)
            this.ctx.describe(`${id}/group`, rect, { role: role === 'tab' ? 'tablist' : 'radiogroup', label: name, owns: labels.map((_, i) => `${id}#${i}`) });
        const w = rect.width() / labels.length;
        labels.forEach((label, i) => {
            const r = Rect.fromMinSize(vec2(rect.min.x + w * i, rect.min.y), vec2(w, rect.height()));
            this.ctx.describe(`${id}#${i}`, r, { role, label, checked: i === selected() });
        });
    }
    /** Drag horizontally or use arrow keys. Returns true when the number changes. */
    dragValue(field) {
        const ctx = this.ctx;
        ctx.claim(field, 'DragValue');
        const id = this.nextId();
        const p = ctx.paint;
        const style = { size: ctx.theme.bodySize, weight: 500 };
        const before = field.value;
        const label = p.glyphs?.layout(field.text, style);
        const rect = this.allocate(vec2(Math.max(64, (label?.width ?? 0) + 26), 30));
        const r = this.interact(id, rect, 'drag');
        ctx.focusable(id, rect);
        field.adjust(r.delta.x);
        if (r.focused) {
            while (ctx.takeKey('ArrowRight') || ctx.takeKey('ArrowUp'))
                field.adjust(1);
            while (ctx.takeKey('ArrowLeft') || ctx.takeKey('ArrowDown'))
                field.adjust(-1);
            if (ctx.takeKey('Home') && field.min !== -Number.MAX_VALUE)
                field.value = field.min;
            if (ctx.takeKey('End') && field.max !== Number.MAX_VALUE)
                field.value = field.max;
        }
        const set = ctx.takeAccessValue(id);
        if (set !== null)
            field.value = set;
        const changed = before !== field.value;
        const valueText = field.text;
        this.describe(id, rect, { role: 'spinbutton', label: '', value: field.value, min: field.min, max: field.max, step: field.speed, valueText });
        if (r.hovered || r.held)
            ctx.cursor = 'ew-resize';
        if (r.pressed)
            field.press.down(ctx.pressOrigin());
        field.press.move(r.pointer ?? rect.center(), r.hovered);
        if (!r.held)
            field.press.up();
        const gel = field.press.frame(rect, ctx.theme, ctx.dt, 0.6);
        const corner = Corner.radius(9);
        p.fill(gel.rect, corner, this.surface.fillColor().fade(1 + gel.hover * 0.6));
        const text = changed ? p.glyphs?.layout(valueText, style) : label;
        if (text)
            p.textCentered(gel.rect, text, this.surface.textColor(), Math.min(gel.scale, (gel.rect.width() - 8) / Math.max(1, text.width)));
        this.focusRing(id, gel.rect, corner);
        if (gel.moving || changed)
            ctx.requestRepaint();
        return changed;
    }
    /** Adds `slider` across the available width and returns `true` when its value changed. */
    slider(slider) {
        this.ctx.claim(slider, 'Slider');
        const rect = this.allocate(vec2(this.availableWidth(), Slider.height(this.ctx.theme, slider.scale)));
        const id = this.nextId();
        const r = this.interact(id, rect, 'drag');
        this.ctx.focusable(id, rect);
        const before = slider.value;
        const set = this.ctx.takeAccessValue(id);
        if (set !== null)
            slider.value = Math.min(Math.max(set, slider.min), slider.max);
        const fraction = slider.step === null && slider.min === 0 && slider.max === 1;
        const valueText = slider.text?.(slider.value) ?? (fraction ? `${Math.round(slider.value * 100)}%` : undefined);
        this.describe(id, rect, { role: 'slider', label: '', value: slider.value, min: slider.min, max: slider.max, step: slider.step ?? undefined, valueText });
        if (r.pressed)
            slider.press(this.ctx.pressOrigin().x);
        if (r.held && r.pointer)
            slider.drag(r.pointer.x);
        if (r.released)
            slider.release();
        if (r.focused) {
            if (this.ctx.takeKey('ArrowRight') || this.ctx.takeKey('ArrowUp'))
                slider.nudge(1);
            if (this.ctx.takeKey('ArrowLeft') || this.ctx.takeKey('ArrowDown'))
                slider.nudge(-1);
        }
        const f = slider.frame(rect, this.ctx.theme, this.surface, this.ctx.dt, this.ctx.pixelsPerPoint);
        const p = this.ctx.paint;
        p.fill(f.track, Corner.CAPSULE, f.trackColor);
        p.fill(f.fill, Corner.CAPSULE, f.fillColor);
        for (const t of f.ticks)
            p.fill(t, Corner.CAPSULE, f.tickColor);
        p.addGlass(f.glass);
        this.focusRing(id, f.thumb, Corner.CAPSULE);
        if (f.moving)
            this.ctx.requestRepaint();
        return slider.value !== before;
    }
    /** Returns true when the stepper's value changed this frame. */
    stepper(stepper) {
        const ctx = this.ctx;
        ctx.claim(stepper, 'Stepper');
        const id = this.nextId();
        const h = ctx.theme.controlHeight;
        const rect = this.allocate(vec2(this.availableWidth(), h));
        const buttons = new Rect(vec2(Math.max(rect.min.x, rect.max.x - 2.5 * h), rect.min.y), rect.max);
        const mid = buttons.center().x;
        const r = this.interact(id, buttons, 'drag');
        ctx.focusable(id, rect);
        const before = stepper.value;
        const set = ctx.takeAccessValue(id);
        if (set !== null)
            stepper.value = set;
        if (r.focused) {
            if (ctx.takeKey('ArrowUp') || ctx.takeKey('ArrowRight'))
                stepper.nudge(1);
            if (ctx.takeKey('ArrowDown') || ctx.takeKey('ArrowLeft'))
                stepper.nudge(-1);
            if (ctx.takeKey('Home'))
                stepper.value = stepper.min;
            if (ctx.takeKey('End'))
                stepper.value = stepper.max;
        }
        const direction = ctx.pressOrigin().x < mid ? -1 : 1;
        const over = (r.pointer?.x ?? mid) < mid ? -1 : 1;
        const holding = r.held && r.hovered && direction === over;
        const delay = stepper.hold(direction, r.pressed, holding, ctx.now());
        if (delay < Infinity)
            ctx.requestRepaintAfter(delay);
        const { value, min, max, step } = stepper;
        const valueText = stepper.text?.(value) ?? String(value);
        this.describe(id, rect, { role: 'spinbutton', label: '', min, max, value, step, valueText });
        const p = ctx.paint;
        const ink = this.surface.textColor();
        if (p.glyphs) {
            const label = p.glyphs.layout(valueText, { size: ctx.theme.bodySize, weight: 500 });
            const width = buttons.min.x - rect.min.x - 8;
            if (width > 0) {
                const box = Rect.fromMinSize(rect.min, vec2(Math.min(width, label.width), h));
                p.textCentered(box, label, ink, Math.min(1, width / Math.max(1, label.width)));
            }
        }
        for (const side of [-1, 1]) {
            const button = side < 0 ? stepper.minus : stepper.plus;
            const enabled = side < 0 ? value > min : value < max;
            const box = Rect.fromCenterSize(vec2(mid + side * buttons.width() / 4, buttons.center().y), vec2(buttons.width() / 2 - 3, h));
            const active = enabled && r.hovered && over === side && (!r.held || direction === side);
            const pointer = r.pointer ?? box.center();
            if (active && r.pressed)
                button.press(ctx.pressOrigin());
            if (button.isHeld() && (!holding || !enabled))
                button.release(pointer);
            button.pointer(pointer, active);
            this.paintButton(button, box, enabled ? 1 : 0.35, enabled);
        }
        this.focusRing(id, buttons, Corner.CAPSULE);
        return before !== value;
    }
    /** Registers a drag handle over an existing rectangle. Space or Enter picks it up by keyboard. */
    dragSource(group, rect, item, handle = rect) {
        return this.ctx.dragDrop.source(this, group, this.nextId(), rect, item, handle);
    }
    /** Returns the item once, on release or keyboard activation of this destination. */
    dropZone(group, rect, label) {
        return this.ctx.dragDrop.zone(this, group, this.nextId(), rect, label);
    }
    /** Adds trailing grips to rows with unique values. Apply the returned move after drawing the list. */
    reorder(group, rows) {
        const ctx = this.ctx;
        const grips = [];
        let move = null;
        for (const [to, row] of rows.entries()) {
            const { rect } = row;
            const handle = new Rect(vec2(Math.max(rect.min.x, rect.max.x - 40), rect.min.y), rect.max);
            const picked = this.dragSource(group, rect, row, handle);
            const grip = this.lastResponse();
            grips.push(grip.id);
            if (grip.focused && !picked) {
                const up = ctx.takeKeyPress('ArrowUp');
                const down = ctx.takeKeyPress('ArrowDown');
                if (up?.shift && to > 0)
                    move = { from: to, to: to - 1 };
                if (down?.shift && to + 1 < rows.length)
                    move = { from: to, to: to + 1 };
            }
            const ink = picked || grip.hovered ? ctx.theme.accent : this.surface.secondaryColor();
            const center = handle.center();
            for (const dy of [-4, 0, 4])
                ctx.paint.line(center.add(vec2(-7, dy)), center.add(vec2(7, dy)), 1.6, ink);
            const dropped = this.dropZone(group, rect, row.label);
            if (dropped) {
                const from = rows.findIndex(item => Object.is(item.value, dropped.value));
                if (from >= 0 && from !== to)
                    move = { from, to };
            }
        }
        if (move) {
            if (ctx.isFocusByKey())
                ctx.setFocus(grips[move.to], true);
            ctx.requestRepaint();
        }
        return move;
    }
    /** Selects on press. With `reorderable` set, Tab also reaches each row's grip. */
    navList(list) {
        const ctx = this.ctx;
        ctx.claim(list, 'NavList');
        const id = this.nextId();
        const box = this.allocate(vec2(this.availableWidth(), list.height()));
        const before = list.selected;
        if (ctx.focused() === id) {
            if (ctx.takeKey('ArrowUp'))
                list.selected--;
            if (ctx.takeKey('ArrowDown'))
                list.selected++;
        }
        const rows = list.items.map((_, i) => {
            const r = this.interact(id + '#' + i, list.row(box, i), 'press');
            if (r.clicked)
                list.selected = i;
            return r;
        });
        const selected = rows[list.selected].rect;
        ctx.focusable(id, selected);
        this.describe(id + '/group', box, { role: 'tablist', label: '', owns: rows.map(r => r.id) });
        const p = ctx.paint;
        const accent = ctx.theme.accent.lerp(Color.WHITE, 0.35 * this.surface.darkness());
        const f = list.frame(box, ctx.theme, ctx.dt);
        p.fill(f.highlight, Corner.CAPSULE, this.surface.strongFillColor());
        rows.forEach(({ id, rect, hovered }, i) => {
            const { label, icon } = list.items[i];
            const active = i === list.selected;
            ctx.describe(id, rect, { role: 'tab', label, checked: active });
            const hover = ctx.animate(id + '/hover', hovered && !active ? 1 : 0, Tuning.SNAP);
            const on = ctx.animate(id + '/on', active ? 1 : 0, Tuning.SNAP);
            const cy = rect.center().y;
            const ink = this.surface.textColor();
            p.fill(rect, Corner.CAPSULE, this.surface.fillColor().fade(0.7 * hover));
            p.icon(vec2(rect.min.x + 22, cy), 18, icon, ink.lerp(accent, on));
            if (p.glyphs) {
                const text = p.glyphs.layout(label, { size: ctx.theme.bodySize, weight: active ? 600 : 500 });
                const clip = p.clip;
                if (list.reorderable)
                    p.clip = clip.intersect(new Rect(rect.min, rect.max.sub(vec2(40, 0))));
                p.text(vec2(rect.min.x + 42, cy - text.height / 2), text, ink);
                p.clip = clip;
            }
        });
        this.focusRing(id, selected, Corner.CAPSULE);
        if (list.reorderable) {
            const handles = new Ui(ctx, box, `${id}/moves`, this.surface);
            handles.clip = this.clip;
            const move = handles.reorder(list.moves, rows.map(({ rect }, i) => {
                const item = list.items[i];
                return { ...item, value: item, rect };
            }));
            if (move)
                list.move(move);
        }
        if (f.moving || before !== list.selected)
            ctx.requestRepaint();
        return before !== list.selected;
    }
    /** The first trailing control inherits the title as its accessible name. */
    settingsRow(title, trailing, options = {}) {
        const ctx = this.ctx;
        const id = this.nextId();
        const rect = this.allocate(vec2(this.availableWidth(), 40));
        const p = ctx.paint;
        const cy = rect.center().y;
        let x = rect.min.x;
        if (options.icon) {
            const tile = Rect.fromCenterSize(vec2(x + 14, cy), vec2(28, 28));
            const color = options.color ?? ctx.theme.accent;
            p.gradient(tile, 8, color.lerp(Color.WHITE, 0.14), color, vec2(0, 1));
            p.icon(tile.center(), 17, options.icon, Color.WHITE);
            x += 40;
        }
        const width = ctx.sizeOf(id)?.x ?? 0;
        const start = Math.max(rect.min.x, rect.max.x - width);
        const row = new Ui(ctx, new Rect(vec2(start, rect.min.y), rect.max), id, this.surface, { kind: 'horizontal', row: 40 });
        row.clip = this.clip.intersect(rect);
        row.spacing = this.spacing;
        const out = trailing(row.name(title));
        ctx.remember(id, row.used().size());
        if (p.glyphs && start > x + 8) {
            const text = p.glyphs.layout(title, { size: ctx.theme.bodySize });
            const clip = p.clip;
            p.clip = clip.intersect(new Rect(rect.min, vec2(start - 8, rect.max.y)));
            p.text(vec2(x, cy - text.height / 2), text, this.surface.textColor());
            p.clip = clip;
        }
        return out;
    }
    /**
     * Adds `section`'s title, and under it the content `f` draws while the section is open.
     * Returns `true` when the title was clicked and the section opened or closed.
     */
    collapsing(section, f) {
        const ctx = this.ctx;
        ctx.claim(section, 'Collapsing');
        const id = this.nextId();
        const rect = this.allocate(vec2(this.availableWidth(), 30));
        const r = this.interact(id, rect, 'click');
        ctx.focusable(id, rect);
        if (r.clicked)
            section.open = !section.open;
        this.describe(id, rect, { role: 'button', label: section.title, expanded: section.open });
        const { t, moving } = section.frame(ctx.theme, ctx.dt);
        const p = ctx.paint;
        // The chevron points right when closed and turns a quarter to point down as it opens.
        const mid = vec2(rect.min.x + 8, rect.center().y);
        const a = (t * Math.PI) / 2;
        const turn = (x, y) => mid.add(vec2(x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)));
        const chevron = this.surface.secondaryColor();
        p.line(turn(-2.4, -5), turn(2.8, 0), 2.1, chevron);
        p.line(turn(2.8, 0), turn(-2.4, 5), 2.1, chevron);
        if (p.glyphs) {
            const l = p.glyphs.layout(section.title, { size: ctx.theme.bodySize, weight: 600 });
            p.text(vec2(rect.min.x + 22, rect.center().y - l.height / 2), l, this.surface.textColor());
        }
        this.focusRing(id, rect, 8);
        // Laid out once while closed too, so the first open knows how far to slide.
        if (t > 0.002 || section.height === 0) {
            const shown = section.height * Math.max(t, 0);
            const top = rect.max.y + 4;
            const body = new Ui(ctx, new Rect(vec2(rect.min.x + 22, top), vec2(rect.max.x, this.maxRect.max.y)), `${id}/body`, this.surface);
            body.spacing = this.spacing;
            // Fully open, it leaves room below for focus rings and pressed glass that reach past the content.
            const reveal = new Rect(vec2(-1e6, rect.max.y), vec2(1e6, top + shown + (t > 0.98 ? 40 : 0)));
            body.clip = this.clip.intersect(reveal);
            const clip = p.clip;
            const opacity = p.opacity;
            p.clip = clip.intersect(reveal);
            p.opacity = opacity * Math.min(Math.max((t - 0.15) / 0.85, 0), 1);
            f(body);
            p.clip = clip;
            p.opacity = opacity;
            const height = body.used().size().y + 4;
            if (Math.abs(height - section.height) > 0.5) {
                section.height = height;
                ctx.requestRepaint();
            }
            // Exactly the revealed height and no spacing of its own, so it closes all the way to the title.
            this.space(shown);
        }
        if (moving)
            ctx.requestRepaint();
        return r.clicked;
    }
    /**
     * Draws a fixed glass panel without advancing the layout cursor. The glass blocks input
     * to controls behind it. Coordinates are in screen points, including inside a scroll area.
     */
    panel(panel, f) {
        this.ctx.claim(panel, 'Panel');
        return this.fixedContent(`panel/${panel.key}`, panel.rect.snap(this.ctx.pixelsPerPoint), f, panel);
    }
    /** A fixed rectangle on the current layer. Use the same name each frame. */
    region(name, bounds, f) {
        return this.fixedContent(`${this.id}/region/${name}`, bounds, f);
    }
    fixedContent(id, bounds, f, panel) {
        const ctx = this.ctx;
        const p = ctx.paint;
        const draw = () => {
            const oldClip = p.clip;
            try {
                let inner = bounds;
                let surface = this.surface;
                if (panel) {
                    ctx.interact(`${id}/block`, bounds, 'hover', this.clip);
                    const glass = Glass.of(bounds, panel.corner, panel.material ?? ctx.theme.thick);
                    surface = backdropSurface(ctx.adapter.prepare(panel.key, glass, panel.adaptive));
                    // Keep the outer shadow, then clip the controls to the panel itself.
                    p.clip = oldClip.intersect(this.clip);
                    p.addGlass(glass);
                    const pad = Vec2.splat(Math.max(0, panel.padding));
                    inner = bounds.shrink2(pad.min(bounds.size().mul(0.5)));
                }
                const ui = new Ui(ctx, inner, id, surface);
                ui.spacing = this.spacing;
                ui.clip = this.clip.intersect(bounds);
                p.clip = oldClip.intersect(ui.clip);
                return ctx.withFocusClip(panel ? p.clip : bounds, () => f(ui));
            }
            finally {
                p.clip = oldClip;
            }
        };
        return panel ? ctx.withLayer(ctx.layer(id, panel.order), draw) : draw();
    }
    /**
     * Shows `win` floating over the content, on a layer of its own that comes to the front when it
     * opens or is pressed, with `f` drawing what is inside. Returns what `f` returned, or `undefined` while
     * the window is closed or folded.
     */
    window(win, f) {
        const ctx = this.ctx;
        ctx.claim(win, 'FloatingWindow');
        const id = this.nextId();
        // A hidden window takes no layer, so the context brings it to the front when it shows again.
        if (!win.open && win.frame(ctx.theme, 0, false).presence < 0.005)
            return undefined;
        const p = ctx.paint;
        const layer = ctx.layer(id, 'window');
        return ctx.withLayer(layer, () => {
            const shownHeight = (fold) => lerp(Math.max(win.height, WINDOW_BAR), WINDOW_BAR, fold);
            const draw = () => {
                // From last frame's place, so a press lands on the bar that was drawn.
                const bar = Rect.fromMinSize(win.at, vec2(win.width, WINDOW_BAR));
                if (win.open)
                    ctx.interact(`${id}/block`, Rect.fromMinSize(win.at, vec2(win.width, shownHeight(win.folded ? 1 : 0))), 'click');
                const drag = ctx.interact(`${id}/bar`, bar, 'drag');
                if (drag.pressed) {
                    win.grab = ctx.pressOrigin().sub(win.at);
                    if (ctx.pressCount() === 2)
                        win.folded = !win.folded;
                }
                if (drag.held && drag.pointer)
                    win.at = drag.pointer.sub(win.grab);
                // The bar always stays reachable, so a window dragged to an edge can be dragged back.
                win.at = Rect.fromMinSize(win.at, vec2(win.width, WINDOW_BAR)).clampInside(ctx.screen).min;
                const fr = win.frame(ctx.theme, ctx.dt, drag.held);
                if (fr.moving)
                    ctx.requestRepaint();
                const h = shownHeight(fr.fold);
                const r = Rect.fromMinSize(win.at, vec2(win.width, h)).snap(ctx.pixelsPerPoint);
                const k = fr.presence;
                const scale = lerp(0.82, 1, k);
                const body = Math.abs(k - 1) < 0.001 ? r : r.scaleFromCenter(scale, scale);
                const thick = ctx.theme.thick;
                // Lifting a window only deepens its shadow; everything in it moves as one.
                const material = { ...thick, shadow: thick.shadow * (1 + 0.35 * fr.lift), shadowY: thick.shadowY * (1 + 0.3 * fr.lift) };
                const glass = Glass.of(body, Corner.radius(26), material).withPresence(Math.min(Math.max(k, 0), 1));
                const surface = backdropSurface(ctx.adapter.prepare(win.key, glass, false));
                p.addGlass(glass);
                if (win.open)
                    ctx.describe(`${id}/dialog`, r, { role: 'dialog', label: win.title, modal: false });
                const [oldClip, oldOpacity] = [p.clip, p.opacity];
                const show = smoothstep(0.3, 0.9, k);
                p.clip = Rect.EVERYTHING;
                p.opacity = oldOpacity * show;
                if (p.glyphs) {
                    const title = p.glyphs.layout(win.title, { size: 14, weight: 600 });
                    p.textCentered(Rect.fromMinSize(r.min, vec2(win.width, WINDOW_BAR)), title, surface.textColor());
                }
                const spot = (x, button, part) => new Ui(ctx, Rect.fromCenterSize(vec2(x, r.min.y + WINDOW_BAR / 2), button.measure(ctx.theme, () => 0)), `${id}/${part}`, surface);
                win.foldButton.icon = win.folded ? 'ChevronDown' : 'ChevronUp';
                if (spot(r.max.x - 24, win.foldButton, 'fold').name(win.folded ? 'Expand' : 'Collapse').button(win.foldButton))
                    win.folded = !win.folded;
                if (win.closable && spot(r.min.x + 24, win.closeButton, 'close').name('Close').button(win.closeButton))
                    win.open = false;
                let out;
                if (fr.fold < 0.995) {
                    const inner = new Ui(ctx, new Rect(vec2(r.min.x + 18, r.min.y + WINDOW_BAR), vec2(r.max.x - 18, 1e5)), `${id}/body`, surface);
                    const clip = new Rect(body.min, vec2(body.max.x, r.min.y + h));
                    inner.clip = clip;
                    p.clip = clip;
                    p.opacity = oldOpacity * show * Math.min(Math.max(1 - fr.fold, 0), 1);
                    out = f(inner);
                    const used = inner.used().size().y + WINDOW_BAR + 18;
                    if (Math.abs(used - win.height) > 0.5) {
                        win.height = used;
                        ctx.requestRepaint();
                    }
                }
                [p.clip, p.opacity] = [oldClip, oldOpacity];
                return fr.fold < 0.5 ? out : undefined;
            };
            // A closing window still draws as it shrinks away, but takes no input.
            if (win.open)
                return draw();
            ctx.withInert(draw);
            return undefined;
        });
    }
    /**
     * Adds a table: `header` names the columns, which share the width equally, and each of `rows`
     * holds one text per column. A row under the pointer lights up. Name it with {@link name}.
     */
    table(header, rows) {
        const ctx = this.ctx;
        const p = ctx.paint;
        const id = this.nextId();
        const name = this.pendingName;
        this.pendingName = null;
        const total = this.availableWidth();
        const column = total / Math.max(header.length, 1);
        const text = this.surface.textColor();
        const quiet = this.surface.secondaryColor();
        const separator = this.surface.separatorColor();
        const rowIds = [];
        let area = Rect.NOTHING;
        const spacing = this.spacing;
        this.spacing = 0;
        const line = (cells, i) => {
            const head = i < 0;
            const rect = this.allocate(vec2(total, head ? 28 : 34));
            const rowId = `${id}/${head ? 'head' : `row${i}`}`;
            area = area.union(rect);
            const hovered = !head && this.interact(rowId, rect, 'hover').hovered;
            const lit = ctx.animate(`${rowId}/hover`, hovered ? 1 : 0, Tuning.SNAP);
            if (lit > 0.002)
                p.fill(rect.expand2(vec2(8, 0)), Corner.radius(8), this.surface.fillColor().fade(lit * 0.8));
            const style = head ? { size: 12, weight: 600 } : { size: ctx.theme.bodySize };
            const cellIds = [];
            const clip = p.clip;
            cells.forEach((cell, k) => {
                const box = Rect.fromMinSize(vec2(rect.min.x + column * k, rect.min.y), vec2(column, rect.height()));
                // A long cell is cut at its column rather than running into the next one.
                p.clip = clip.intersect(new Rect(box.min, vec2(box.max.x - 8, box.max.y)));
                if (p.glyphs) {
                    const l = p.glyphs.layout(cell, style);
                    p.text(vec2(box.min.x, rect.center().y - l.height / 2), l, head ? quiet : text);
                }
                const cellId = `${rowId}/${k}`;
                ctx.describe(cellId, box, { role: head ? 'columnheader' : 'cell', label: cell });
                cellIds.push(cellId);
            });
            p.clip = clip;
            p.fill(new Rect(vec2(rect.min.x, rect.max.y - 0.5), vec2(rect.max.x, rect.max.y + 0.5)), Corner.radius(0), separator);
            ctx.describe(rowId, rect, { role: 'row', label: '', owns: cellIds });
            rowIds.push(rowId);
        };
        line(header, -1);
        rows.forEach((cells, i) => line(cells, i));
        this.spacing = spacing;
        ctx.describe(`${id}/table`, area, { role: 'table', label: name ?? '', owns: rowIds });
    }
    /** Groups a heading and its content on a single surface. */
    section(title, content) {
        const id = this.nextId();
        const size = this.ctx.sizeOf(id);
        const box = this.allocate(vec2(this.availableWidth(), (size?.y ?? 0) + 24));
        this.ctx.paint.fill(box, 16, this.surface.fillColor());
        const inner = new Ui(this.ctx, new Rect(box.min.add(vec2(12, 12)), vec2(box.max.x - 12, this.maxRect.max.y)), id, this.surface);
        inner.clip = this.clip;
        inner.spacing = 6;
        inner.label(title, { size: this.ctx.theme.bodySize + 1, weight: 600 });
        const out = content(inner);
        this.ctx.remember(id, inner.used().size());
        return out;
    }
    /** Opens a color well and returns true when its RGB value changes. */
    colorPicker(picker) {
        const ctx = this.ctx;
        ctx.claim(picker, 'ColorPicker');
        const id = this.nextId();
        const rect = this.allocate(vec2(46, 30));
        const r = this.interact(id, rect, 'click');
        ctx.focusable(id, rect);
        const before = picker.hex;
        const popup = picker.popup;
        if (r.clicked) {
            popup.toggle();
            if (popup.open && ctx.isFocusByKey())
                ctx.setFocus(id + '/saturation', true);
        }
        if (r.pressed)
            picker.press.down(ctx.pressOrigin());
        if (r.pointer)
            picker.press.move(r.pointer, r.hovered);
        if (!r.held && picker.press.isHeld())
            picker.press.up();
        const gel = picker.press.frame(rect, ctx.theme, ctx.dt);
        if (gel.moving)
            ctx.requestRepaint();
        const name = this.pendingName ?? 'Color';
        this.pendingName = null;
        const well = Glass.of(gel.rect, Corner.CAPSULE, { ...ctx.theme.regular, tint: picker.color.alpha(0.95), tintFollow: 0.4 });
        applyPress(gel, well);
        ctx.paint.addGlass(well);
        this.focusRing(id, gel.rect, Corner.CAPSULE);
        const hadFocus = ctx.focused()?.startsWith(id + '/') ?? false;
        const leftChannels = picker.channelFocused && !hadFocus && !r.clicked;
        this.drawPopup(popup, gel.rect, ui => {
            ui.spacing = 10;
            ui.space(8);
            const width = Math.max(1, ui.availableWidth() - 16);
            const pad = ui.allocate(vec2(width + 16, 140)).shrink2(vec2(8, 0));
            const bar = ui.allocate(vec2(width + 16, 22)).shrink2(vec2(8, 0));
            const sv = ui.interact(id + '/pad', pad, 'drag');
            const hue = ui.interact(id + '/hue', bar, 'drag');
            if (leftChannels && !sv.pressed && !hue.pressed && !ctx.isPointerDown())
                popup.open = false;
            const clamp = (x) => Math.max(0, Math.min(1, x));
            if ((sv.held || sv.released) && sv.pointer) {
                picker.saturation = clamp((sv.pointer.x - pad.min.x) / width);
                picker.brightness = 1 - clamp((sv.pointer.y - pad.min.y) / pad.height());
            }
            if ((hue.held || hue.released) && hue.pointer) {
                picker.hue = clamp((hue.pointer.x - bar.min.x - 8) / Math.max(1, width - 16));
            }
            const channel = (key, label, box, max) => {
                const part = id + '/' + key;
                ctx.focusable(part, box);
                let value = ctx.takeAccessValue(part);
                if (ctx.focused() === part) {
                    const n = Math.round(picker[key] * max);
                    if (ctx.takeKey('ArrowRight') || ctx.takeKey('ArrowUp'))
                        value = n + 1;
                    if (ctx.takeKey('ArrowLeft') || ctx.takeKey('ArrowDown'))
                        value = n - 1;
                }
                if (value !== null)
                    picker[key] = clamp(value / max);
                const n = Math.round(picker[key] * max);
                ctx.describe(part, box, { role: 'slider', label, min: 0, max, step: 1, value: n, valueText: n + (key === 'hue' ? '°' : '%') });
            };
            channel('saturation', 'Saturation', pad, 100);
            channel('brightness', 'Brightness', pad, 100);
            channel('hue', 'Hue', bar, 360);
            const p = ctx.paint;
            const right = vec2(1, 0);
            p.fill(pad, 14, Color.fromHsv(picker.hue, 1, 1));
            p.gradient(pad, 14, Color.WHITE, Color.white(0), right);
            p.gradient(pad, 14, Color.black(0), Color.BLACK, vec2(0, 1));
            const dot = pad.min.add(vec2(picker.saturation * width, (1 - picker.brightness) * pad.height()));
            const size = 20 + 14 * ctx.animate(sv.id, sv.held ? 1 : 0, Tuning.PRESS);
            const lens = Rect.fromCenterSize(dot, vec2(size, size));
            p.stroke(lens, Corner.CAPSULE, 2, Color.white(0.95));
            p.addGlass(Glass.of(lens, Corner.CAPSULE, ctx.theme.lens));
            const track = bar.shrink2(vec2(0, 6));
            p.withMask(p.addMask(track, Corner.CAPSULE, false), () => {
                for (let i = 0; i < 6; i++) {
                    const strip = Rect.fromMinSize(track.min.add(vec2(i * width / 6, 0)), vec2(width / 6 + 0.5, track.height()));
                    p.gradient(strip, 0, Color.fromHsv(i / 6, 0.95, 1), Color.fromHsv((i + 1) / 6, 0.95, 1), right);
                }
            });
            const lift = 8 * ctx.animate(hue.id, hue.held ? 1 : 0, Tuning.PRESS);
            const center = vec2(bar.min.x + 8 + picker.hue * (width - 16), bar.center().y);
            p.addGlass(Glass.of(Rect.fromCenterSize(center, vec2(26 + lift, 20 + lift)), Corner.CAPSULE, ctx.theme.lens));
            ui.focusRing(id + '/saturation', pad, 14);
            ui.focusRing(id + '/brightness', pad, 14);
            ui.focusRing(hue.id, bar, Corner.CAPSULE);
            const key = ctx.focused();
            const detail = key === id + '/saturation' ? 'Saturation' : key === id + '/brightness' ? 'Brightness' : key === hue.id ? 'Hue' : '';
            ui.secondary(detail ? picker.hex + '   ' + detail : picker.hex);
        });
        picker.channelFocused = popup.open && hadFocus;
        if (hadFocus && !popup.open && ctx.isFocusByKey())
            ctx.setFocus(id, true);
        ctx.describe(id, rect, { role: 'button', label: name + ' ' + picker.hex, expanded: popup.open });
        const changed = picker.hex !== before;
        if (changed)
            ctx.requestRepaint();
        return changed;
    }
    /** Adds `toggle` and returns `true` when it flipped. */
    switch(toggle) {
        this.ctx.claim(toggle, 'Switch');
        const rect = this.allocate(Switch.size(toggle.scale));
        const id = this.nextId();
        const r = this.interact(id, rect.expand(4), 'drag');
        this.ctx.focusable(id, rect);
        const before = toggle.on;
        if (this.ctx.takeAccessClick(id))
            toggle.toggle();
        this.describe(id, rect, { role: 'switch', label: '', checked: toggle.on });
        if (r.pressed && r.pointer)
            toggle.press(r.pointer.x);
        if (r.held && r.pointer)
            toggle.drag(r.pointer.x);
        if (r.released)
            toggle.release(r.pointer?.x ?? rect.center().x);
        if (r.focused && (this.ctx.takeKey('Space') || this.ctx.takeKey('Enter')))
            toggle.toggle();
        const f = toggle.frame(rect, this.ctx.theme, this.surface, this.ctx.dt, this.ctx.pixelsPerPoint);
        const p = this.ctx.paint;
        p.fill(f.track, Corner.CAPSULE, f.offColor);
        p.fill(f.track, Corner.CAPSULE, f.onColor);
        p.addGlass(f.glass);
        this.focusRing(id, f.track, Corner.CAPSULE);
        if (f.moving)
            this.ctx.requestRepaint();
        return toggle.on !== before;
    }
    /** Adds `control` across the available width and returns `true` when the choice changed. */
    segmented(control) {
        this.ctx.claim(control, 'Segmented');
        const natural = control.size();
        const width = control.fit ? natural.x : this.dir.kind === 'vertical' ? this.maxRect.width() : natural.x;
        const rect = this.allocate(vec2(width, natural.y));
        const id = this.nextId();
        const r = this.interact(id, rect, 'drag');
        this.ctx.focusable(id, rect);
        const before = control.selected;
        this.describeParts(id, rect, control.labels, i => (control.selected = i), () => control.selected);
        if (r.pressed && r.pointer)
            control.press(r.pointer.x);
        if (r.held && r.pointer)
            control.drag(r.pointer.x);
        if (r.released)
            control.release(r.pointer?.x ?? rect.center().x);
        if (r.focused) {
            if (this.ctx.takeKey('ArrowRight'))
                control.nudge(1);
            if (this.ctx.takeKey('ArrowLeft'))
                control.nudge(-1);
        }
        const f = control.frame(rect, this.ctx.theme, this.surface, this.ctx.dt, this.ctx.pixelsPerPoint);
        const p = this.ctx.paint;
        const glyphs = p.glyphs;
        p.fill(f.track, Corner.CAPSULE, f.trackColor);
        // The quiet labels show outside the thumb, the loud ones inside it over the face, so the lens
        // bends the chosen label as it moves.
        if (glyphs) {
            p.withMask(p.addMask(f.thumb, Corner.CAPSULE, true), () => {
                f.cells.forEach((cell, i) => p.textCentered(cell, glyphs.layout(control.labels[i], { size: f.fontSize, weight: 500 }), f.quietColor));
            });
        }
        p.fill(f.thumb, Corner.CAPSULE, f.faceColor);
        if (glyphs) {
            p.withMask(p.addMask(f.thumb, Corner.CAPSULE), () => {
                f.cells.forEach((cell, i) => p.textCentered(cell, glyphs.layout(control.labels[i], { size: f.fontSize, weight: 600 }), f.loudColor, f.grow));
            });
        }
        p.addGlass(f.glass);
        this.focusRing(id, f.track, Corner.CAPSULE);
        if (f.moving)
            this.ctx.requestRepaint();
        return control.selected !== before;
    }
    /** Adds `bar` floating with its center at `center`, outside the layout. Returns `true` when the selection changed. */
    tabBar(bar, center) {
        this.ctx.claim(bar, 'TabBar');
        const id = this.nextId();
        const rect = Rect.fromCenterSize(center, bar.size()).snap(this.ctx.pixelsPerPoint);
        const r = this.interact(id, rect, 'drag');
        this.ctx.focusable(id, rect);
        const before = bar.selected;
        this.describeParts(id, rect, bar.tabs.map(t => t.label), i => (bar.selected = i), () => bar.selected, 'tab');
        if (r.pressed && r.pointer)
            bar.down(r.pointer);
        if (r.held && r.pointer)
            bar.move(r.pointer);
        if (r.released && r.pointer)
            bar.up(r.pointer);
        if (r.focused) {
            if (this.ctx.takeKey('ArrowRight'))
                bar.nudge(1);
            if (this.ctx.takeKey('ArrowLeft'))
                bar.nudge(-1);
        }
        const f = bar.frame(center, this.ctx.theme, this.ctx.dt, this.ctx.pixelsPerPoint, this.ctx.adapter);
        drawTabBar(this.ctx.paint, bar, f);
        if (this.ctx.showsFocus(id))
            this.ctx.paint.stroke(f.bar.bounds().expand(3.5), Corner.CAPSULE, 2.5, f.accent);
        if (f.moving)
            this.ctx.requestRepaint();
        return bar.selected !== before;
    }
    /**
     * Adds `area` across the available width and lays out what `f` adds in it, scrolled. A wheel
     * over it, a finger dragging it or its bar scroll it, and Tab scrolls a control into view.
     */
    scroll(area, f) {
        this.ctx.claim(area, 'ScrollArea');
        const ctx = this.ctx;
        const p = ctx.paint;
        const id = this.nextId();
        const view = this.allocate(vec2(this.availableWidth(), area.height ?? this.availableHeight()));
        const input = ctx.scrollArea(id, view, this.clip, area.axis);
        const now = ctx.now();
        const x = area.axis === 'vertical' ? null : this.scrollFrame(area, view, input, id, 'x');
        const y = area.axis === 'horizontal' ? null : this.scrollFrame(area, view, input, id, 'y');
        const ppp = ctx.pixelsPerPoint;
        const left = view.min.x - Math.round((x?.offset ?? 0) * ppp) / ppp;
        const top = view.min.y - Math.round((y?.offset ?? 0) * ppp) / ppp;
        const oldClip = p.clip;
        const oldMask = p.mask;
        // Room on the sides for shadows and for glass that swells under a press.
        const sides = x ? view : new Rect(vec2(view.min.x - 30, view.min.y), vec2(view.max.x + 30, view.max.y));
        p.clip = oldClip.intersect(sides);
        if (area.fade > 0 && ((x && x.max > 0.5) || (y && y.max > 0.5))) {
            const edge = (o) => Math.min(Math.max(o / 24, 0), 1) * area.fade;
            p.mask = p.addMask(sides, Corner.radius(0), false, {
                left: x ? edge(x.offset) : 0, right: x ? edge(x.max - x.offset) : 0,
                top: y ? edge(y.offset) : 0, bottom: y ? edge(y.max - y.offset) : 0,
            });
        }
        const pad = area.padding;
        const width = Math.max(view.width() - 2 * pad.x, x ? area.contentWidth : 0);
        const body = new Rect(vec2(left + pad.x, top + pad.y), vec2(left + pad.x + width, y ? top + 1e5 : view.max.y - pad.y));
        const ui = new Ui(ctx, body, id, this.surface);
        ui.spacing = this.spacing;
        ui.clip = this.clip.intersect(view);
        const mark = ctx.revealMark();
        const out = ctx.withFocusClip(view, () => f(ui), !!x, !!y);
        p.clip = oldClip;
        p.mask = oldMask;
        if (x && area.x.measure(view.width(), Math.max(body.max.x, ui.used().max.x) - left + pad.x))
            ctx.requestRepaint();
        if (y && area.measure(view.height(), ui.used().max.y - top + pad.y))
            ctx.requestRepaint();
        const reveal = ctx.takeReveal(mark, view);
        if (reveal) {
            if (x)
                area.x.reveal(reveal.min.x - left, reveal.max.x - left, 12, now);
            if (y)
                area.reveal(reveal.min.y - top, reveal.max.y - top, 12, now);
            // The scroll frame already ran before layout found the focused control.
            ctx.requestRepaint();
        }
        if (x)
            this.drawScrollBar(area, view, x, 'x');
        if (y)
            this.drawScrollBar(area, view, y);
        return out;
    }
    /**
     * Draws fixed-height rows around the viewport. For interactive lists, pass the sorted
     * indices of rows with controls in tabRows. The first and last interactive rows on
     * either side are also laid out so Tab and Shift+Tab can enter or leave the viewport.
     * Height excludes spacing. Keep persistent controls outside the callback, keyed by index.
     */
    scrollRows(area, rowHeight, count, draw, tabRows = []) {
        const stride = rowHeight + this.spacing;
        if (!Number.isSafeInteger(count) || count < 0 || !(rowHeight > 0 && stride > 0 && Number.isFinite(stride))) {
            throw new RangeError('Expected a nonnegative row count and positive finite row height and stride');
        }
        this.scroll(area, body => {
            const width = body.availableWidth();
            const bounds = body.allocate(vec2(width, count ? count * stride - body.spacing : 0));
            if (body.clip.height() <= 0)
                return;
            const first = Math.min(count, Math.max(0, Math.floor((body.clip.min.y - bounds.min.y) / stride)));
            const end = Math.min(count, first + Math.ceil(body.clip.height() / stride) + 2);
            const render = (i) => {
                const origin = vec2(bounds.min.x, bounds.min.y + i * stride);
                // A control keeps its identity when a different row scrolls into the first slot.
                const row = new Ui(body.ctx, Rect.fromMinSize(origin, vec2(width, rowHeight)), `${body.id}/row/${i}`, body.surface);
                row.spacing = body.spacing;
                row.clip = body.clip;
                const mark = body.ctx.revealMark();
                draw(row, i);
                if (body.ctx.revealMark() !== mark) {
                    // The focused row must still exist on the next frame, even across a large gap.
                    if (origin.y < body.clip.min.y || origin.y + rowHeight > body.clip.max.y) {
                        area.jump(i * stride, body.ctx.now());
                        body.ctx.requestRepaint();
                    }
                }
            };
            const edges = (lo, hi) => {
                const a = tabRows[lo];
                const b = tabRows[hi - 1];
                if (lo >= hi || a === undefined || b === undefined)
                    return;
                render(a);
                if (b !== a)
                    render(b);
            };
            if (tabRows.length)
                edges(lowerBound(tabRows, 0), lowerBound(tabRows, first));
            for (let i = first; i < end; i++)
                render(i);
            if (tabRows.length)
                edges(lowerBound(tabRows, end), lowerBound(tabRows, count));
        });
    }
    scrollFrame(area, view, input, id, axis) {
        const ctx = this.ctx;
        const now = ctx.now();
        const state = axis === 'x' ? area.x : area;
        state.wheel(input.wheel[axis], now);
        if (input.pressed)
            state.press(ctx.pressOrigin()[axis], now);
        if ((input.held || input.released) && input.pointer)
            state.drag(input.pointer[axis], now);
        if (input.released)
            state.release(now);
        else if (!input.held && state.isDragging())
            state.cancel();
        // A mouse takes the whole track; a finger only the thumb.
        const bar = this.scrollBar(area, view, state.offset, axis);
        const grab = bar && bar.travel > 0 && ctx.interact(`${id}/bar/${axis}`, bar.hit, 'drag', this.clip, undefined, bar.thumb);
        if (grab && bar && grab.pointer && (grab.held || grab.released)) {
            if (grab.pressed) {
                const at = ctx.pressOrigin()[axis] - bar.top;
                state.barGrab = at >= 0 && at <= bar.length ? at : bar.length / 2;
            }
            state.jump(((grab.pointer[axis] - state.barGrab - bar.trackTop) / bar.travel) * state.max(), now);
        }
        return state.frame(ctx.dt, now, ctx.theme.reduceMotion, !!grab && (grab.hovered || grab.held));
    }
    drawScrollBar(area, view, f, axis = 'y') {
        const ctx = this.ctx;
        const drawn = this.scrollBar(area, view, f.offset, axis);
        if (drawn && f.bar > 0.004) {
            const wide = 3 * f.wide;
            const r = drawn.strip(drawn.top, drawn.length, BAR_INSET, BAR_WIDTH + wide);
            ctx.paint.fill(r, Corner.CAPSULE, Color.black(0.38).lerp(Color.white(0.45), this.surface.darkness()).fade(f.bar));
        }
        if (f.moving)
            ctx.requestRepaint();
        else if (f.bar > 0.004)
            ctx.requestRepaintAfter(BAR_REST);
    }
    // Where the bar of `area` goes in `view`: shorter while the content stretches past an end.
    scrollBar(area, view, offset, axis) {
        const max = (axis === 'x' ? area.x : area).max();
        if (max <= 1)
            return null;
        const ends = barEnds(area.corner);
        const size = view.size()[axis];
        const trackTop = view.min[axis] + ends;
        const track = size - ends * 2;
        if (track < 8)
            return null;
        const full = Math.min(Math.max((size / (max + size)) * track, Math.min(28, track)), track);
        const over = Math.abs(offset - Math.min(Math.max(offset, 0), max));
        const length = Math.max(full - over * 0.6, 12);
        const travel = track - length;
        const top = trackTop + travel * Math.min(Math.max(offset / max, 0), 1);
        const strip = (start, span, inset, thickness) => axis === 'x'
            ? Rect.fromMinSize(vec2(start, view.max.y - inset - thickness), vec2(span, thickness))
            : Rect.fromMinSize(vec2(view.max.x - inset - thickness, start), vec2(thickness, span));
        return { top, length, trackTop, travel, strip, hit: strip(trackTop, track, 0, 14), thumb: strip(top, length, 0, 14) };
    }
    /**
     * Draws `popup` growing out of `anchor` while it is open, with what `f` adds in it, on a popup
     * layer above everything else. Returns what `f` returned, or `undefined` while it is closed.
     */
    popup(popup, anchor, f) {
        this.ctx.claim(popup, 'Popup');
        return this.drawPopup(popup, anchor, f);
    }
    drawPopup(popup, anchor, f) {
        const ctx = this.ctx;
        const id = this.nextId();
        const fr = popup.frame(anchor, ctx.screen, ctx.theme, ctx.dt);
        if (!fr)
            return undefined;
        if (fr.moving)
            ctx.requestRepaint();
        const p = ctx.paint;
        const layer = ctx.layer(id, 'popup');
        return ctx.withLayer(layer, () => {
            // It floats free of the clip and fade of a scroll area it was opened from.
            const [oldClip, oldMask, oldOpacity] = [p.clip, p.mask, p.opacity];
            p.clip = Rect.EVERYTHING;
            p.mask = 0;
            // Blocks what is below it, between its items too.
            if (popup.open)
                ctx.interact(`${id}/block`, fr.shape, 'hover');
            const glass = Glass.of(fr.shape, Corner.radius(fr.radius), fr.material).withPresence(fr.presence);
            const surface = backdropSurface(ctx.adapter.prepare(popup.key, glass, false));
            p.addGlass(glass);
            let out;
            const drawContent = () => {
                p.clip = fr.shape.shrink(1);
                p.opacity = fr.show;
                const c = fr.content;
                const ui = new Ui(ctx, new Rect(c.min.add(vec2(8, 8)), vec2(c.max.x - 8, c.min.y + 1e5)), id, surface);
                ui.clip = fr.shape.shrink(1);
                ui.spacing = 2;
                out = f(ui);
                p.clip = Rect.EVERYTHING;
                p.opacity = 1;
                if (popup.open && popup.measure(ui.used().height() + 16))
                    ctx.requestRepaint();
            };
            if (popup.open)
                drawContent();
            else if (fr.show > 0.01)
                ctx.withInert(drawContent);
            // The content comes into focus as the bubble forms. The blur fades with the bubble, so it never outlasts it.
            if (fr.blur >= 0.5 && fr.presence > 0.001) {
                p.addGlass(Glass.of(fr.shape.shrink(1), Corner.radius(Math.max(fr.radius - 1, 0)), Material.blur(fr.blur)).withPresence(fr.presence));
            }
            [p.clip, p.mask, p.opacity] = [oldClip, oldMask, oldOpacity];
            if (popup.settled() && (ctx.pressedOutside(fr.shape.union(anchor)) || ctx.secondaryPressedOutside(fr.shape) || ctx.takeKey('Escape')))
                popup.open = false;
            if (!popup.open)
                ctx.clearLayer(layer);
            return out;
        });
    }
    /**
     * Adds `select`, a dropdown button showing the chosen option that grows into a menu of options
     * when clicked or activated by keyboard. Returns `true` when the selection changed.
     */
    select(select) {
        this.ctx.claim(select, 'Select');
        const ctx = this.ctx;
        const p = ctx.paint;
        const glyphs = p.glyphs;
        const name = this.pendingName;
        this.pendingName = null;
        const before = select.selected;
        const width = select.width ?? Math.min(Math.max(this.availableWidth(), 120), 260);
        const rect = this.allocate(vec2(width, ctx.theme.controlHeight));
        const id = this.nextId();
        const r = this.interact(id, rect, 'click');
        ctx.focusable(id, rect);
        select.button.label = select.value();
        select.button.icon = select.icon;
        if (r.pointer)
            select.button.pointer(r.pointer);
        if (r.pressed && r.pointer)
            select.button.press(r.pointer);
        if (r.released && r.pointer)
            select.button.release(r.pointer);
        let openedByKey = false;
        if (!select.popup.open) {
            if (r.clicked) {
                select.popup.open = true;
                openedByKey = ctx.isFocusByKey();
            }
            else if (r.focused && (ctx.takeKey('ArrowDown') || ctx.takeKey('ArrowUp'))) {
                select.popup.open = true;
                openedByKey = true;
            }
        }
        const optPrefix = `${id}/opt/`;
        const listboxId = `${id}/listbox`;
        if (select.popup.open && !select.wasOpen) {
            select.highlighted = Math.min(Math.max(Math.round(select.selected), 0), select.options.length - 1);
            select.lastPointer = r.pointer;
            if (openedByKey || ctx.isFocusByKey())
                ctx.setFocus(`${optPrefix}${select.highlighted}`, true);
        }
        const fade = 1 - popupPresence(select.popup.progress());
        const f = select.button.frame(rect, ctx.theme, this.surface, ctx.dt, ctx.adapter);
        for (const c of f.fills)
            p.fill(f.rect, f.corner, c.fade(fade));
        if (f.glass)
            p.addGlass(f.glass.withPresence(f.glass.presence * fade));
        const color = f.labelColor.fade(fade);
        const cy = f.rect.center().y;
        let left = f.rect.min.x + 15;
        if (f.icon) {
            const iconSize = f.iconSize * f.labelScale;
            p.icon(vec2(left + iconSize * 0.5, cy), iconSize, f.icon, color);
            left += iconSize + 7;
        }
        const chevronX = f.rect.max.x - 18;
        if (glyphs) {
            const l = glyphs.layout(select.value(), { size: f.fontSize, weight: 600 });
            const oldClip = p.clip;
            p.clip = oldClip.intersect(new Rect(vec2(left - 2, f.rect.min.y), vec2(chevronX - 10, f.rect.max.y)));
            p.textScaled(vec2(left, cy - l.height * 0.5), l, color, f.labelScale, vec2(left, cy));
            p.clip = oldClip;
        }
        p.icon(vec2(chevronX, cy), 15 * f.labelScale, 'ChevronsUpDown', color.fade(0.62));
        this.focusRing(id, f.rect, f.corner);
        if (f.moving)
            ctx.requestRepaint();
        select.popup.width = Math.max(select.width ?? f.rect.width(), f.rect.width());
        this.drawPopup(select.popup, f.rect, menu => {
            if (select.popup.open) {
                const focused = ctx.focused();
                const inMenu = focused === id || (focused !== null && focused.startsWith(optPrefix));
                // Tabbing out of the open menu closes it cleanly instead of leaving it floating.
                if (select.popup.settled() && ctx.isFocusByKey() && focused !== null && !inMenu) {
                    select.popup.open = false;
                }
            }
            if (select.popup.open) {
                if (ctx.takeKey('ArrowDown')) {
                    select.nudgeHighlight(1);
                    ctx.setFocus(`${optPrefix}${select.highlighted}`, true);
                }
                if (ctx.takeKey('ArrowUp')) {
                    select.nudgeHighlight(-1);
                    ctx.setFocus(`${optPrefix}${select.highlighted}`, true);
                }
                if (ctx.takeKey('Home')) {
                    select.highlighted = 0;
                    ctx.setFocus(`${optPrefix}0`, true);
                }
                if (ctx.takeKey('End')) {
                    select.highlighted = select.options.length - 1;
                    ctx.setFocus(`${optPrefix}${select.highlighted}`, true);
                }
                if (select.popup.settled() && ctx.takeKey('Escape')) {
                    select.popup.open = false;
                    ctx.setFocus(id, true);
                }
                // Enter after a mouse open picks the highlighted option and returns focus to the button.
                if (select.popup.settled() && !ctx.focused() && select.highlighted >= 0 && ctx.takeKey('Enter')) {
                    select.selected = select.highlighted;
                    select.popup.open = false;
                    ctx.setFocus(id, true);
                }
            }
            const pointerMoved = !!r.pointer && (!select.lastPointer || !r.pointer.equals(select.lastPointer));
            select.lastPointer = r.pointer;
            const optIds = [];
            let listRect = Rect.NOTHING;
            for (let i = 0; i < select.options.length; i++) {
                const optId = `${optPrefix}${i}`;
                optIds.push(optId);
                const active = i === select.highlighted;
                const row = menu.drawMenuRow(select.options[i], { checked: i === select.selected }, 'option', optId, select.popup.open && active, select.popup.open && active);
                listRect = listRect.union(row.rect);
                if (pointerMoved && row.hovered && select.popup.open)
                    select.highlighted = i;
                if (row.clicked && select.popup.open) {
                    const byKey = ctx.isFocusByKey();
                    select.selected = i;
                    select.popup.open = false;
                    if (byKey)
                        ctx.setFocus(id, true);
                }
            }
            if (select.popup.open) {
                ctx.describe(listboxId, listRect, { role: 'listbox', label: name ?? select.value(), owns: optIds });
            }
        });
        const value = select.value();
        ctx.describe(id, f.rect, {
            role: 'combobox',
            label: name ?? value,
            valueText: value,
            expanded: select.popup.open,
            owns: select.popup.open ? [listboxId] : undefined,
        });
        select.wasOpen = select.popup.open;
        return select.selected !== before;
    }
    /**
     * Attaches `menu` to `target` (a control's {@link Response} or a {@link Rect}), opening at the
     * pointer on right-click or touch long-press, or at the focused control on Shift+F10 or the
     * ContextMenu key. Choosing any {@link Ui.menuItem} inside `f` closes the menu. Returns what `f`
     * returned, or `undefined` while closed.
     */
    contextMenu(menu, target, f) {
        this.ctx.claim(menu, 'ContextMenu');
        const ctx = this.ctx;
        const name = this.pendingName;
        this.pendingName = null;
        const id = this.nextId();
        const targetRect = target instanceof Rect ? target : target.rect;
        const controlId = target instanceof Rect ? null : target.id;
        const trigger = ctx.contextTarget(id, targetRect, controlId, this.clip);
        let focusIndex = null;
        if (trigger) {
            menu.openAt(trigger.at);
            menu.opener = trigger.byKey ? trigger.opener : null;
            menu.highlighted = trigger.byKey ? 0 : -1;
            menu.lastPointer = ctx.pointer();
            if (trigger.byKey)
                focusIndex = 0;
        }
        const bounds = ctx.screen.width() > 18 && ctx.screen.height() > 18 ? ctx.screen.shrink(9) : ctx.screen;
        const at = vec2(Math.min(Math.max(menu.anchor.x, bounds.min.x), bounds.max.x), Math.min(Math.max(menu.anchor.y, bounds.min.y), bounds.max.y));
        const anchor = Rect.fromCenterSize(at, Vec2.splat(18));
        menu.popup.width = menu.width;
        const menuRoleId = `${id}/menu`;
        const out = this.drawPopup(menu.popup, anchor, inner => {
            const itemPrefix = `${inner.id}/`;
            if (menu.popup.open) {
                const focused = ctx.focused();
                const inMenu = focused !== null && focused.startsWith(itemPrefix);
                // Tabbing out of the open menu closes it cleanly instead of leaving it floating.
                if (menu.popup.settled() && ctx.isFocusByKey() && focused !== null && !inMenu) {
                    menu.popup.open = false;
                    menu.opener = null;
                }
            }
            let enterIndex = null;
            if (menu.popup.open) {
                if (ctx.takeKey('ArrowDown')) {
                    if (menu.itemCount > 0)
                        menu.nudgeHighlight(1);
                    else
                        menu.highlighted = 0;
                    focusIndex = menu.highlighted;
                }
                if (ctx.takeKey('ArrowUp')) {
                    if (menu.itemCount > 0)
                        menu.nudgeHighlight(-1);
                    else
                        menu.highlighted = 0;
                    focusIndex = menu.highlighted;
                }
                if (ctx.takeKey('Home') && menu.itemCount > 0) {
                    menu.highlighted = 0;
                    focusIndex = 0;
                }
                if (ctx.takeKey('End') && menu.itemCount > 0) {
                    menu.highlighted = menu.itemCount - 1;
                    focusIndex = menu.highlighted;
                }
                if (menu.popup.settled() && ctx.takeKey('Escape')) {
                    menu.popup.open = false;
                    if (menu.opener)
                        ctx.setFocus(menu.opener, true);
                    menu.opener = null;
                }
                if (menu.popup.settled() && !ctx.focused() && menu.highlighted >= 0 && ctx.takeKey('Enter')) {
                    enterIndex = menu.highlighted;
                }
            }
            const pointer = ctx.pointer();
            const pointerMoved = !!pointer && (!menu.lastPointer || !pointer.equals(menu.lastPointer));
            menu.lastPointer = pointer;
            const mc = {
                highlighted: menu.highlighted,
                pointerMoved,
                open: menu.popup.open,
                focusIndex,
                enterIndex,
                setHighlight: (index) => { menu.highlighted = index; },
                itemIds: [],
                bounds: Rect.NOTHING,
                picked: false,
            };
            inner.menuContext = mc;
            const res = f(inner);
            inner.menuContext = null;
            menu.itemCount = mc.itemIds.length;
            if (menu.highlighted >= mc.itemIds.length)
                menu.highlighted = mc.itemIds.length - 1;
            if (mc.picked) {
                const byKey = ctx.isFocusByKey() || enterIndex !== null;
                menu.popup.open = false;
                if (byKey && menu.opener)
                    ctx.setFocus(menu.opener, true);
                menu.opener = null;
            }
            else if (menu.popup.open && mc.itemIds.length > 0) {
                ctx.describe(menuRoleId, mc.bounds, { role: 'menu', label: name ?? menu.label, owns: mc.itemIds });
            }
            return res;
        });
        if (!menu.popup.open && menu.wasOpen) {
            menu.highlighted = -1;
            menu.opener = null;
        }
        menu.wasOpen = menu.popup.open;
        return out;
    }
    /**
     * Shows `text` in a small bubble above the control added last, once the pointer has rested on
     * it for {@link TOOLTIP_WAIT} seconds.
     */
    tooltip(text) {
        const ctx = this.ctx;
        const r = this.last;
        if (!text || !r?.hovered)
            return;
        const rested = ctx.hoveredFor(r.id) - TOOLTIP_WAIT;
        if (ctx.isPointerDown())
            return;
        if (rested < 0) {
            ctx.requestRepaintAfter(-rested);
            return;
        }
        const t = Math.min(rested / 0.16, 1);
        if (t < 1)
            ctx.requestRepaint();
        const glyphs = ctx.paint.glyphs;
        if (!glyphs)
            return;
        const l = glyphs.layout(text, { size: 12, weight: 500 });
        const size = vec2(l.width + 22, l.height + 13);
        let cy = r.rect.min.y - 8 - size.y * 0.5;
        if (cy - size.y * 0.5 < 6)
            cy = r.rect.max.y + 8 + size.y * 0.5;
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
    /**
     * Draws `sheet` on the `modal` layer over a dimmed scrim, with what `f` adds inside it. Traps
     * Tab focus and screen readers while open, and returns focus to what opened it when closed by
     * keyboard. Returns what `f` returned, or `undefined` while closed.
     */
    sheet(sheet, f) {
        this.ctx.claim(sheet, 'Sheet');
        const ctx = this.ctx;
        const id = this.nextId();
        const wasOpen = sheet.wasOpen;
        if (sheet.open && !wasOpen) {
            const opener = ctx.focused() ?? ctx.lastClicked();
            sheet.opener = opener ? { id: opener, byKey: ctx.isFocusByKey() } : null;
        }
        else if (!sheet.open && wasOpen) {
            if (sheet.opener && ctx.isFocusByKey())
                ctx.setFocus(sheet.opener.id, true);
            sheet.opener = null;
        }
        const fr = sheet.frame(ctx.screen, ctx.theme, ctx.dt);
        if (!fr) {
            sheet.wasOpen = false;
            return undefined;
        }
        if (fr.moving)
            ctx.requestRepaint();
        const p = ctx.paint;
        const layer = ctx.layer(id, 'modal');
        return ctx.withLayer(layer, () => {
            const [oldClip, oldMask, oldOpacity] = [p.clip, p.mask, p.opacity];
            p.clip = Rect.EVERYTHING;
            p.mask = 0;
            p.fill(ctx.screen, 0, Color.black(0.32 * fr.scrim));
            // Only an open sheet blocks input below; a closing sheet hands the window back at once.
            const scrim = sheet.open ? ctx.interact(`${id}/scrim`, ctx.screen, 'press') : null;
            if (sheet.open)
                ctx.interact(`${id}/panel`, fr.shape, 'hover');
            const glass = Glass.of(fr.shape, Corner.radius(fr.radius), ctx.theme.thick).withPresence(fr.presence);
            const surface = backdropSurface(ctx.adapter.prepare(sheet.key, glass, false));
            p.addGlass(glass);
            if (sheet.open)
                ctx.describe(`${id}/dialog`, fr.shape, { role: 'dialog', label: sheet.title || 'Dialog' });
            let out;
            const drawBody = () => {
                p.clip = fr.shape.shrink(1);
                p.opacity = fr.show;
                let top = fr.shape.min.y;
                if (sheet.placement === 'bottom') {
                    p.fill(Rect.fromCenterSize(vec2(fr.shape.center().x, top + 10), vec2(36, 5)), Corner.CAPSULE, surface.tertiaryColor());
                    top += 16;
                }
                const hasHeader = sheet.title.length > 0 || sheet.closeButton;
                if (hasHeader) {
                    const headerH = 52;
                    const headerRect = Rect.fromMinSize(vec2(fr.shape.min.x, top), vec2(fr.shape.width(), headerH));
                    const glyphs = p.glyphs;
                    if (sheet.title && glyphs) {
                        const l = glyphs.layout(sheet.title, { size: 17, weight: 600 });
                        const titlePos = vec2(headerRect.min.x + 24, headerRect.center().y - l.height * 0.5);
                        p.text(titlePos, l, surface.textColor());
                        ctx.describe(`${id}/title`, Rect.fromMinSize(titlePos, vec2(l.width, l.height)), { role: 'text', label: sheet.title });
                    }
                    if (sheet.closeButton) {
                        const btnSize = sheet.closeBtn.measure(ctx.theme, () => 0);
                        const btnBox = Rect.fromMinSize(vec2(headerRect.max.x - 16 - btnSize.x, headerRect.center().y - btnSize.y * 0.5), btnSize);
                        const closeUi = new Ui(ctx, btnBox, `${id}/close`, surface);
                        closeUi.clip = fr.shape.shrink(1);
                        if (closeUi.name('Close').button(sheet.closeBtn))
                            sheet.open = false;
                    }
                    top += headerH;
                    p.line(vec2(fr.shape.min.x + 20, top), vec2(fr.shape.max.x - 20, top), 1, surface.separatorColor());
                }
                const bodyH = Math.max(fr.shape.max.y - top, 24);
                const bodyRect = Rect.fromMinSize(vec2(fr.shape.min.x, top), vec2(fr.shape.width(), bodyH));
                const bodyUi = new Ui(ctx, bodyRect, id, surface);
                bodyUi.clip = fr.shape.shrink(1);
                let contentH = 0;
                out = bodyUi.scroll(sheet.scroller, inner => {
                    const res = f(inner);
                    const used = inner.used();
                    contentH = used.height() > 0 ? used.max.y - inner.maxRect.min.y : 0;
                    return res;
                });
                const chromeH = (top - fr.shape.min.y) + sheet.scroller.padding.y * 2;
                if (sheet.open && sheet.measure(chromeH + contentH))
                    ctx.requestRepaint();
            };
            if (sheet.open)
                drawBody();
            else if (fr.show > 0.01)
                ctx.withInert(drawBody);
            [p.clip, p.mask, p.opacity] = [oldClip, oldMask, oldOpacity];
            let closedByKey = false;
            if (sheet.open && sheet.dismissible && sheet.settled() && ctx.isTopModal(layer)) {
                if (ctx.takeKey('Escape')) {
                    sheet.open = false;
                    closedByKey = true;
                }
                else if (scrim?.pressed) {
                    sheet.open = false;
                }
            }
            if (sheet.open) {
                ctx.modalLayer(layer);
                sheet.wasOpen = true;
            }
            else {
                ctx.clearLayer(layer);
                if (wasOpen || sheet.opener) {
                    if (sheet.opener && (closedByKey || ctx.isFocusByKey()))
                        ctx.setFocus(sheet.opener.id, true);
                    sheet.opener = null;
                }
                sheet.wasOpen = false;
            }
            return out;
        });
    }
    /**
     * Draws `alert` centered on the `modal` layer over a dimmed scrim. Clicking outside does not
     * dismiss it; choosing an action or pressing Escape closes it and returns the chosen action's
     * index, or `null` when nothing was chosen this frame.
     */
    alert(alert) {
        this.ctx.claim(alert, 'Alert');
        const ctx = this.ctx;
        const id = this.nextId();
        const wasOpen = alert.wasOpen;
        if (alert.open && !wasOpen) {
            const opener = ctx.focused() ?? ctx.lastClicked();
            alert.opener = opener ? { id: opener, byKey: ctx.isFocusByKey() } : null;
        }
        else if (!alert.open && wasOpen) {
            if (alert.opener && ctx.isFocusByKey())
                ctx.setFocus(alert.opener.id, true);
            alert.opener = null;
        }
        const fr = alert.frame(ctx.screen, ctx.theme, ctx.dt);
        if (!fr) {
            alert.wasOpen = false;
            return null;
        }
        if (fr.moving)
            ctx.requestRepaint();
        const p = ctx.paint;
        const layer = ctx.layer(id, 'modal');
        return ctx.withLayer(layer, () => {
            const [oldClip, oldMask, oldOpacity] = [p.clip, p.mask, p.opacity];
            p.clip = Rect.EVERYTHING;
            p.mask = 0;
            p.fill(ctx.screen, 0, Color.black(0.32 * fr.scrim));
            // Alerts require an explicit choice, so the scrim blocks input below without dismissing.
            if (alert.open) {
                ctx.interact(`${id}/scrim`, ctx.screen, 'hover');
                ctx.interact(`${id}/panel`, fr.shape, 'hover');
            }
            const glass = Glass.of(fr.shape, Corner.radius(fr.radius), ctx.theme.thick).withPresence(fr.presence);
            const surface = backdropSurface(ctx.adapter.prepare(alert.key, glass, false));
            p.addGlass(glass);
            if (alert.open)
                ctx.describe(`${id}/dialog`, fr.shape, { role: 'alertdialog', label: alert.title });
            let chosen = null;
            const drawBody = () => {
                p.clip = fr.shape.shrink(1);
                p.opacity = fr.show;
                const padX = 22;
                const innerW = Math.max(fr.shape.width() - padX * 2, 120);
                const cx = fr.shape.center().x;
                let y = fr.shape.min.y + 22;
                if (alert.icon) {
                    const destructive = alert.actions.some(a => a.kind === 'destructive');
                    p.icon(vec2(cx, y + 14), 28, alert.icon, destructive ? Color.RED : ctx.theme.accent);
                    y += 38;
                }
                const glyphs = p.glyphs;
                const titleStyle = { size: 16, weight: 600 };
                const titleLh = Math.ceil((glyphs?.layout('Hg', titleStyle).height ?? 16) * 1.15);
                const titleMeasure = (s) => (glyphs ? glyphs.layout(s, titleStyle).width : s.length * 9);
                const titleLines = wrap(alert.title, innerW, titleMeasure);
                const titleTop = y;
                for (const line of titleLines) {
                    const text = alert.title.slice(line.start, line.end).trimEnd();
                    if (glyphs && text) {
                        const l = glyphs.layout(text, titleStyle);
                        p.text(vec2(cx - l.width * 0.5, y + (titleLh - l.height) * 0.5), l, surface.textColor());
                    }
                    y += titleLh;
                }
                ctx.describe(`${id}/title`, Rect.fromMinSize(vec2(fr.shape.min.x + padX, titleTop), vec2(innerW, Math.max(y - titleTop, titleLh))), {
                    role: 'text', label: alert.title,
                });
                const count = alert.buttons.length;
                const btnH = ctx.theme.controlHeight;
                const btnGap = count === 2 ? 10 : 8;
                const actionsH = count === 2 ? btnH : count * btnH + Math.max(count - 1, 0) * btnGap;
                const bottomPad = 20;
                const actionsTopGap = 18;
                // Anchor buttons at the bottom so long messages scroll instead of clipping actions.
                const actionsY = Math.max(fr.shape.max.y - bottomPad - actionsH, y + 8);
                let messageNaturalH = 0;
                if (alert.message) {
                    y += 8;
                    const msgStyle = { size: 13 };
                    const msgLh = Math.ceil((glyphs?.layout('Hg', msgStyle).height ?? 13) * 1.2);
                    const msgMeasure = (s) => (glyphs ? glyphs.layout(s, msgStyle).width : s.length * 7);
                    const msgLines = wrap(alert.message, innerW, msgMeasure);
                    messageNaturalH = Math.max(msgLines.length * msgLh, msgLh);
                    const availMsgH = Math.max(actionsY - actionsTopGap - y, msgLh);
                    const msgView = Rect.fromMinSize(vec2(fr.shape.min.x + padX, y), vec2(innerW, Math.min(messageNaturalH, availMsgH)));
                    const msgUi = new Ui(ctx, msgView, `${id}/message`, surface);
                    msgUi.spacing = 0;
                    msgUi.clip = fr.shape.shrink(1);
                    alert.scroller.height = msgView.height();
                    msgUi.scroll(alert.scroller, inner => {
                        const topY = inner.maxRect.min.y;
                        for (let n = 0; n < msgLines.length; n++) {
                            const line = msgLines[n];
                            const text = alert.message.slice(line.start, line.end).trimEnd();
                            const lineRect = inner.allocate(vec2(innerW, msgLh));
                            if (glyphs && text) {
                                const l = glyphs.layout(text, msgStyle);
                                p.text(vec2(cx - l.width * 0.5, lineRect.min.y + (msgLh - l.height) * 0.5), l, surface.secondaryColor());
                            }
                        }
                        ctx.describe(`${id}/message`, Rect.fromMinSize(vec2(fr.shape.min.x + padX, topY), vec2(innerW, messageNaturalH)), {
                            role: 'text', label: alert.message,
                        });
                    });
                    y += messageNaturalH;
                }
                const btnUi = new Ui(ctx, Rect.fromMinSize(vec2(fr.shape.min.x + padX, actionsY), vec2(innerW, actionsH)), `${id}/actions`, surface);
                btnUi.clip = fr.shape.shrink(1);
                if (count === 2) {
                    const w = (innerW - btnGap) * 0.5;
                    for (let i = 0; i < 2; i++) {
                        const box = Rect.fromMinSize(vec2(fr.shape.min.x + padX + i * (w + btnGap), actionsY), vec2(w, btnH)).snap(ctx.pixelsPerPoint);
                        if (btnUi.drawButton(alert.buttons[i], 1, undefined, box).clicked) {
                            chosen = i;
                            alert.open = false;
                        }
                    }
                }
                else {
                    let by = actionsY;
                    for (let i = 0; i < count; i++) {
                        const box = Rect.fromMinSize(vec2(fr.shape.min.x + padX, by), vec2(innerW, btnH)).snap(ctx.pixelsPerPoint);
                        if (btnUi.drawButton(alert.buttons[i], 1, undefined, box).clicked) {
                            chosen = i;
                            alert.open = false;
                        }
                        by += btnH + (i < count - 1 ? btnGap : 0);
                    }
                }
                const totalH = (y - fr.shape.min.y) + actionsTopGap + actionsH + bottomPad;
                if (alert.open && alert.measure(totalH))
                    ctx.requestRepaint();
            };
            if (alert.open)
                drawBody();
            else if (fr.show > 0.01)
                ctx.withInert(drawBody);
            [p.clip, p.mask, p.opacity] = [oldClip, oldMask, oldOpacity];
            let closedByKey = false;
            if (alert.open && alert.escapeCancels && alert.settled() && ctx.isTopModal(layer) && ctx.takeKey('Escape')) {
                const cancel = alert.actions.findIndex(a => a.kind === 'cancel');
                if (cancel >= 0)
                    chosen = cancel;
                // Never activate a lone destructive action on Escape; dismiss without choosing it.
                else if (alert.actions.length === 1 && alert.actions[0].kind !== 'destructive')
                    chosen = 0;
                alert.open = false;
                closedByKey = true;
            }
            if (alert.open) {
                ctx.modalLayer(layer);
                alert.wasOpen = true;
            }
            else {
                ctx.clearLayer(layer);
                if (wasOpen || alert.opener) {
                    if (alert.opener && (closedByKey || ctx.isFocusByKey()))
                        ctx.setFocus(alert.opener.id, true);
                    alert.opener = null;
                }
                alert.wasOpen = false;
            }
            return chosen;
        });
    }
    /**
     * Draws the active pills of `toast` on the `toast` layer without stealing focus or blocking
     * input outside the pills. Returns the id of a toast whose action button was clicked this frame,
     * or `null`.
     */
    toast(toast) {
        this.ctx.claim(toast, 'Toast');
        const ctx = this.ctx;
        const id = this.nextId();
        const fr = toast.frame(ctx.screen, ctx.theme, ctx.now(), ctx.dt);
        if (!fr.items.length)
            return null;
        if (fr.moving)
            ctx.requestRepaint();
        else if (fr.nextWake < Infinity)
            ctx.requestRepaintAfter(fr.nextWake);
        const p = ctx.paint;
        const glyphs = p.glyphs;
        const textStyle = { size: ctx.theme.bodySize, weight: 500 };
        const lineH = Math.ceil((glyphs?.layout('Hg', textStyle).height ?? ctx.theme.bodySize) * 1.2);
        const measureText = (s) => (glyphs ? glyphs.layout(s, textStyle).width : s.length * 8);
        const measureBtn = (label, size) => glyphs?.layout(label, { size, weight: 600 }).width ?? label.length * 7;
        let acted = null;
        ctx.withLayer(ctx.layer(id, 'toast'), () => {
            const [oldClip, oldMask, oldOpacity] = [p.clip, p.mask, p.opacity];
            p.clip = Rect.EVERYTHING;
            p.mask = 0;
            for (const item of fr.items) {
                const padX = 16;
                const padY = 10;
                const iconW = item.icon ? 26 : 0;
                const actionSize = item.action ? item.action.measure(ctx.theme, measureBtn) : null;
                const closeSize = item.closeBtn ? item.closeBtn.measure(ctx.theme, () => 0) : null;
                const trailingW = (actionSize ? actionSize.x + 10 : 0) + (closeSize ? closeSize.x + 8 : 0);
                const maxPillW = Math.min(440, Math.max(ctx.screen.width() - 32, 160));
                const maxTextW = Math.max(maxPillW - padX * 2 - iconW - trailingW, 80);
                const lines = wrap(item.message, maxTextW, measureText).slice(0, 2);
                let textW = 0;
                for (const line of lines)
                    textW = Math.max(textW, measureText(item.message.slice(line.start, line.end).trimEnd()));
                const textH = Math.max(lines.length, 1) * lineH;
                const wantW = Math.min(Math.max(padX * 2 + iconW + textW + trailingW, 120), maxPillW);
                const wantH = Math.max(textH + padY * 2, (actionSize?.y ?? 0) + 12, (closeSize?.y ?? 0) + 12, 42);
                if (toast.measure(item.id, vec2(wantW, wantH)))
                    ctx.requestRepaint();
                const corner = lines.length > 1 ? Corner.radius(22) : Corner.CAPSULE;
                const glass = Glass.of(item.shape, corner, { ...ctx.theme.thick, shadowRadius: 20, shadowY: 8 }).withPresence(item.presence);
                const surface = backdropSurface(ctx.adapter.prepare(item.key, glass, false));
                p.addGlass(glass);
                const drawPill = () => {
                    const pill = item.open ? ctx.interact(`${id}/${item.id}`, item.shape, 'hover') : null;
                    if (item.open) {
                        ctx.describe(`${id}/${item.id}/status`, item.shape, { role: 'status', label: item.message });
                    }
                    p.clip = item.shape.shrink(1);
                    p.opacity = item.show;
                    const cy = item.shape.center().y;
                    let x = item.shape.min.x + padX;
                    if (item.icon) {
                        p.icon(vec2(x + 9, cy), 18, item.icon, item.iconColor ?? surface.textColor());
                        x += iconW;
                    }
                    const textTop = cy - textH * 0.5;
                    for (let n = 0; n < lines.length; n++) {
                        const line = lines[n];
                        const text = item.message.slice(line.start, line.end).trimEnd();
                        if (glyphs && text) {
                            const l = glyphs.layout(text, textStyle);
                            p.text(vec2(x, textTop + n * lineH + (lineH - l.height) * 0.5), l, surface.textColor());
                        }
                    }
                    let right = item.shape.max.x - 10;
                    let childHovered = false;
                    if (item.closeBtn && closeSize) {
                        const box = Rect.fromMinSize(vec2(right - closeSize.x, cy - closeSize.y * 0.5), closeSize).snap(ctx.pixelsPerPoint);
                        const closeUi = new Ui(ctx, box, `${id}/${item.id}/close`, surface);
                        closeUi.clip = item.shape.shrink(1);
                        if (closeUi.name('Dismiss').drawButton(item.closeBtn, 1, undefined, box).clicked)
                            toast.dismiss(item.id);
                        if (closeUi.lastResponse()?.hovered)
                            childHovered = true;
                        right -= closeSize.x + 8;
                    }
                    if (item.action && actionSize) {
                        const box = Rect.fromMinSize(vec2(right - actionSize.x, cy - actionSize.y * 0.5), actionSize).snap(ctx.pixelsPerPoint);
                        const actionUi = new Ui(ctx, box, `${id}/${item.id}/action`, surface);
                        actionUi.clip = item.shape.shrink(1);
                        if (actionUi.drawButton(item.action, 1, undefined, box).clicked) {
                            acted = item.id;
                            toast.dismiss(item.id);
                        }
                        if (actionUi.lastResponse()?.hovered)
                            childHovered = true;
                    }
                    // Re-run on hover changes so leaving a paused toast immediately schedules its wake.
                    if (toast.setHovered(item.id, Boolean(pill?.hovered) || childHovered))
                        ctx.requestRepaint();
                    p.clip = Rect.EVERYTHING;
                    p.opacity = 1;
                };
                if (item.open)
                    drawPill();
                else
                    ctx.withInert(drawPill);
            }
            [p.clip, p.mask, p.opacity] = [oldClip, oldMask, oldOpacity];
        });
        return acted;
    }
    /** `icon` `size` points large, in the surface's text color unless `color` is given. */
    icon(icon, size, color) {
        const r = this.allocate(vec2(size, size));
        this.ctx.paint.icon(r.center(), size, icon, color ?? this.surface.textColor());
        return r;
    }
    /**
     * `picture` in a box `size` points large. `description` is read to screen readers; leave it
     * out for a picture that only decorates.
     */
    image(picture, size, options = {}) {
        const r = this.allocate(size);
        this.ctx.paint.image(r, options.corner ?? Corner.radius(0), picture, options.fit);
        // Its own counter, like a label's, so a description coming and going does not shift the ids of controls after it.
        if (options.description)
            this.ctx.describe(`${this.id}/image${++this.texts}`, r, { role: 'img', label: options.description });
        return r;
    }
    /** A ring around `rect` while the control `id` has keyboard focus. */
    focusRing(id, rect, corner) {
        if (this.ctx.showsFocus(id))
            this.ctx.paint.stroke(rect.expand(3.5), corner, 2.5, this.ctx.theme.accent.alpha(0.85));
    }
}
