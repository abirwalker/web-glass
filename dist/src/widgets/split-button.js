import { backdropSurface, newKey } from '../adapt.js';
import { tuning, Tuning } from '../animation.js';
import { Rect, smoothstep, Vec2, vec2 } from '../geometry.js';
import { Corner, Glass, glassShape } from '../material.js';
import { Press } from './press.js';
const diameter = 52;
const gap = 12;
const pitch = diameter + gap;
/** A floating button that separates into tinted actions, after rust-glass's widgets/button.rs. */
export class SplitButton {
    open = false;
    icon;
    items;
    key = newKey();
    main = new Press();
    drops;
    constructor(icon, items) {
        if (!items.length)
            throw new RangeError('SplitButton needs at least one action');
        this.icon = icon;
        this.items = [...items];
        this.drops = items.map(() => new Press());
    }
    /** @internal */
    show(ui) {
        const { ctx } = ui;
        const { theme, paint } = ctx;
        const count = this.items.length + 1;
        const columns = Math.min(count, Math.max(1, Math.floor((ui.availableWidth() + gap) / pitch)));
        const bounds = ui.allocate(vec2(columns * pitch - gap, Math.ceil(count / columns) * pitch - gap));
        const home = Rect.fromMinSize(bounds.min, Vec2.splat(diameter));
        const id = ui.nextId();
        const main = ui.interact(id, home, 'click');
        ctx.focusable(id, home);
        const childFocused = ctx.focused()?.startsWith(id + '/');
        const handlesEscape = main.focused || childFocused || ctx.focused() === null;
        if (main.clicked)
            this.open = !this.open;
        else if (this.open && (ctx.pressedOutside(bounds) || (handlesEscape && ctx.takeKey('Escape')))) {
            this.open = false;
        }
        function press(effect, rect, response) {
            if (response?.pointer) {
                effect.move(response.pointer, response.hovered);
                if (response.pressed)
                    effect.down(response.pointer);
            }
            if (!response?.held)
                effect.up();
            const frame = effect.frame(rect, theme, ctx.dt, response ? 1 : 0);
            if (frame.moving)
                ctx.requestRepaint();
            return frame;
        }
        const base = press(this.main, home, main);
        const shapes = [glassShape(base.rect, Corner.CAPSULE)];
        let glow = base.glow;
        let lead = 0;
        let tail = 1;
        let clicked = null;
        const target = Number(this.open);
        const rotation = ctx.animate(id + '/rotation', target, theme.reduceMotion ? null : Tuning.BOUNCY);
        const faces = this.items.map((item, i) => {
            const part = `${id}/${i}`;
            const t = ctx.animate(part, target, theme.reduceMotion ? null : tuning(0.4 + 0.055 * i, 0.72));
            const progress = Math.min(1, Math.max(0, t));
            lead = Math.max(lead, progress);
            tail = Math.min(tail, progress);
            const offset = vec2((i + 1) % columns, Math.floor((i + 1) / columns)).mul(pitch);
            const center = home.center().add(offset.mul(t));
            const rect = Rect.fromCenterSize(center, Vec2.splat(diameter * (0.45 + 0.55 * progress)));
            // A travelling drop must never steal a click from the opener or another action.
            const cell = Rect.fromCenterSize(home.center().add(offset), Vec2.splat(pitch));
            const response = this.open ? ui.interact(part, rect.intersect(cell), 'click') : undefined;
            if (response?.hovered)
                ui.tooltip(item.label);
            if (response?.clicked)
                clicked = i;
            const frame = press(this.drops[i], rect, response);
            if (frame.glow && (!glow || frame.glow.strength > glow.strength))
                glow = frame.glow;
            if (progress > 0)
                shapes.push(glassShape(frame.rect, Corner.CAPSULE, item.tint.alpha(0.62 * progress)));
            return { part, item, rect, frame, progress };
        });
        if (clicked !== null)
            this.open = false;
        if (!this.open && childFocused)
            ctx.setFocus(id);
        ui.describe(id, home, { role: 'button', label: this.icon, expanded: this.open });
        const glass = Glass.group(shapes, theme.regular);
        glass.fuse = 22 * smoothstep(0, 0.25, lead) * (1 - smoothstep(0.55, 0.96, tail));
        const surface = backdropSurface(ctx.adapter.prepare(this.key, glass, true));
        glass.brightness = 0.02 * Math.max(0, base.amount);
        glass.glowAt = glow;
        paint.addGlass(glass);
        const center = base.rect.center();
        const color = surface.textColor();
        if (this.icon === 'Plus') {
            for (let k = 0; k < 2; k++) {
                const angle = rotation * Math.PI / 4 + k * Math.PI / 2;
                const arm = vec2(Math.cos(angle), Math.sin(angle)).mul(8.5 * base.scale);
                paint.line(center.sub(arm), center.add(arm), 2.4, color);
            }
        }
        else {
            paint.icon(center, 22 * base.scale, this.icon, color);
        }
        ui.focusRing(id, home, Corner.CAPSULE);
        for (const { part, item, rect, frame, progress } of faces) {
            const opacity = Math.min(1, Math.max(0, (progress - 0.35) / 0.5));
            if (opacity > 0)
                paint.icon(frame.rect.center(), 22 * frame.scale * (0.6 + 0.4 * opacity), item.icon, color.fade(opacity));
            if (this.open) {
                ctx.focusable(part, rect);
                ui.describe(part, rect, { role: 'button', label: item.label });
                ui.focusRing(part, rect, Corner.CAPSULE);
            }
        }
        return clicked;
    }
}
