import { Adapter } from '../adapt.js';
import { Spring } from '../animation.js';
import { Rect, Vec2, vec2 } from '../geometry.js';
import { PaintList } from '../gpu/paint-list.js';
import { Theme } from '../theme.js';
import { DragState } from '../widgets/drag-drop.js';
// Seconds between presses that count as a double click.
const DOUBLE_PRESS = 0.45;
/** Seconds a finger holds still before opening a context menu. */
export const LONG_PRESS_WAIT = 0.5;
const LONG_PRESS_SLOP = 10;
const ORDERS = ['background', 'content', 'bar', 'window', 'modal', 'popup', 'toast', 'tooltip'];
export class Context {
    theme;
    /** What the frame draws. Hand it to the renderer after {@link Context.end}. */
    paint = new PaintList();
    /** Adapts glass to what is behind it. Feed it the renderer's measurements before {@link Context.begin}. */
    adapter = new Adapter();
    cursor = null;
    /** @internal */
    dragDrop = new DragState();
    /** Where text fields type. Set by {@link listen}; without one, they show their text but take none. */
    textHost = null;
    /** Where screen readers read the controls. Set by {@link listen}; without one, controls describe nothing. */
    accessHost = null;
    /** Called as input arrives, so a loop that sleeps while nothing changes draws again. {@link runFrames} sets it. */
    wake = null;
    /** Seconds since the last frame, at most 1/24 so a long pause is not one huge step. */
    dt = 1 / 60;
    pixelsPerPoint = 1;
    screen = Rect.NOTHING;
    time = null;
    frameNo = 0;
    repaint = false;
    // Input, as it stood at the last begin.
    pointerAt = null;
    down = false;
    pressedNow = false;
    releasedNow = false;
    delta = Vec2.ZERO;
    wheelDelta = Vec2.ZERO;
    origin = Vec2.ZERO;
    presses = 0;
    nodes = [];
    actions = new Map();
    readerFocus = null;
    lastPress = -Infinity;
    touch = false;
    keys = [];
    // Input since the last begin.
    queued = [];
    layers = [];
    zTop = 0;
    current = 0;
    hits = [];
    prevHits = [];
    hovered = null;
    releasedOver = null;
    scrollX = null;
    scrollY = null;
    pendingSwipe = null;
    swipeStarted = false;
    revealing = false;
    revealRect = null;
    revealed = 0;
    repaintAt = Infinity;
    tip = { id: '', since: 0, frame: 0 };
    editing = null;
    typed = null;
    springs = new Map();
    active = null;
    focus = null;
    focusByKey = false;
    focusList = [];
    focusItems = [];
    drawn = new Set();
    warned = new WeakSet();
    focusSeen = false;
    clickedId = null;
    frameModal = null;
    prevModal = null;
    inert = false;
    focusClip = null;
    sizes = new Map();
    contextTargets = [];
    prevContextTargets = [];
    focusRects = new Map();
    prevFocusRects = new Map();
    secondaryPressedAt = null;
    contextKeyPressed = false;
    contextTrigger = null;
    touchHold = null;
    constructor(theme = new Theme()) {
        this.theme = theme;
    }
    /** Where {@link PaintList.text} and icons get their glyphs: the renderer's atlas. */
    set glyphs(source) {
        this.paint.glyphs = source;
    }
    pointerMove(p) {
        this.push({ kind: 'move', p });
    }
    /** The pointer went down at `p`; `touch` for a finger, which can drag a scroll area. */
    pointerDown(p, touch = false) {
        this.push({ kind: 'down', p, touch });
    }
    /** A wheel or trackpad scrolled by `delta` points, positive towards the end, with the pointer at `p`. */
    wheel(delta, p) {
        this.push({ kind: 'wheel', delta, p });
    }
    pointerUp(p) {
        this.push({ kind: 'up', p });
    }
    /** Secondary click (right-click or platform context-menu gesture) at `p`. */
    secondaryClick(p) {
        this.push({ kind: 'secondary', p });
    }
    /** The pointer was taken away, by the system or by leaving the window: lets go without clicking. */
    pointerCancel() {
        this.push({ kind: 'cancel' });
    }
    /** The text host's value or selection changed: the selection runs from `anchor` to `caret`. */
    textInput(value, anchor, caret) {
        this.push({ kind: 'text', value, anchor, caret });
    }
    /** The text host lost focus to something outside the window's controls. */
    textBlur() {
        this.push({ kind: 'textBlur' });
    }
    /**
     * A key was pressed. Returns `true` when the context handles that key, so the page can prevent
     * its default. Tab past the last control, or Shift+Tab past the first, is the page's: focus
     * leaves the controls and the page moves it on.
     */
    keyDown(key, shift = false) {
        const k = key === 'F10' && shift ? 'ContextMenu' : KEYS[key];
        if (!k)
            return false;
        if (k === 'ContextMenu') {
            if (!this.resolveContextTargetForFocus(this.contextTargets, this.focusRects))
                return false;
            this.push({ kind: 'contextKey' });
            return true;
        }
        if (k === 'Tab' && this.tabLeaves(shift)) {
            this.push({ kind: 'leave' });
            return false;
        }
        this.push({ kind: 'key', key: k, shift });
        return true;
    }
    /** Focus came in from the page by Tab: the first control takes it, or the last after Shift+Tab. */
    focusIn(back) {
        this.push({ kind: 'enter', back });
    }
    /** Focus went to the page, by a click or a screen reader, so no control has it. */
    focusOut() {
        this.push({ kind: 'leave' });
    }
    push(e) {
        this.queued.push(e);
        this.wake?.();
    }
    /** Starts a frame at `time` seconds for a window `size` points large. */
    begin(size, ppp, time) {
        this.dt = this.time === null ? 1 / 60 : Math.min(Math.max(time - this.time, 0), 1 / 24);
        this.time = time;
        this.pixelsPerPoint = ppp;
        this.screen = Rect.fromMinSize(Vec2.ZERO, size);
        this.frameNo++;
        this.repaint = false;
        if (this.repaintAt <= time)
            this.repaintAt = Infinity;
        const release = this.applyInput();
        const t = this.theme;
        this.paint.begin({ ppp, glassTint: t.glassTint, reduceTransparency: t.reduceTransparency, increaseContrast: t.increaseContrast });
        this.adapter.begin(t, this.dt);
        [this.hits, this.prevHits] = [this.prevHits, this.hits];
        this.hits.length = 0;
        [this.contextTargets, this.prevContextTargets] = [this.prevContextTargets, this.contextTargets];
        this.contextTargets.length = 0;
        [this.focusRects, this.prevFocusRects] = [this.prevFocusRects, this.focusRects];
        this.focusRects.clear();
        this.contextTrigger = null;
        this.cursor = null;
        this.hovered = null;
        this.releasedOver = null;
        this.scrollX = this.scrollY = null;
        this.swipeStarted = false;
        if (this.pressedNow || (!this.down && !this.releasedNow))
            this.pendingSwipe = null;
        const p = this.pointerAt;
        if (p) {
            const hover = this.hitAt(p);
            this.hovered = hover.control?.id ?? null;
            if (release)
                this.releasedOver = release === p ? this.hovered : this.hitAt(release).control?.id ?? null;
            // Down and release can arrive in one frame. Capture at the press, but test clicks at release.
            const { control, scroll, area, top } = this.pressedNow && (p.x !== this.origin.x || p.y !== this.origin.y)
                ? this.hitAt(this.origin) : hover;
            const layerCmp = scroll && control ? this.compareLayers(scroll.layer, control.layer) : 0;
            if (scroll && layerCmp >= 0 && (this.wheelDelta !== Vec2.ZERO || (this.pressedNow && this.touch))) {
                this.scrollX = scroll.scroll === 'vertical' ? null : scroll.id;
                this.scrollY = scroll.scroll === 'horizontal' ? null : scroll.id;
                // Only enclosing Ui scopes on the same layer may take the other axis.
                for (let i = area - 1; i >= 0 && (!this.scrollX || !this.scrollY); i--) {
                    const parent = this.prevHits[i];
                    if (!parent.scroll || parent.layer !== scroll.layer || !scroll.id.startsWith(parent.id + '/'))
                        continue;
                    if (parent.scroll !== 'vertical')
                        this.scrollX ??= parent.id;
                    if (parent.scroll !== 'horizontal')
                        this.scrollY ??= parent.id;
                }
            }
            // A finger drags the scroll area unless it landed on a control drawn over it. The control
            // under it then stays hovered but not pressed.
            const fingerScroll = !!scroll && this.pressedNow && this.touch &&
                (!control || layerCmp > 0 || (layerCmp === 0 && (area > top || control.sense === 'hover')));
            if (fingerScroll) {
                if (this.scrollX && this.scrollY && this.scrollX !== this.scrollY) {
                    this.pendingSwipe = { x: this.scrollX, y: this.scrollY };
                }
                else
                    this.active = scroll.id;
            }
            if (this.pendingSwipe) {
                const delta = p.sub(this.origin);
                if (delta.length() >= 4) {
                    this.active = Math.abs(delta.x) > Math.abs(delta.y) ? this.pendingSwipe.x : this.pendingSwipe.y;
                    this.pendingSwipe = null;
                    this.swipeStarted = true;
                }
            }
            if (control && this.pressedNow && control.sense !== 'hover' && !fingerScroll)
                this.active = control.id;
            // A press raises the layer it lands on above the others of its order.
            const pressed = fingerScroll ? scroll : control ?? scroll;
            if (this.pressedNow && pressed)
                this.layers[pressed.layer].z = ++this.zTop;
        }
        if (this.dragDrop.registered) {
            const over = release ?? p;
            const hit = over && this.active !== null ? this.hitAt(over) : null;
            const blocked = (layer) => !this.isTopModal(layer) ||
                (hit?.control !== undefined && this.compareLayers(hit.control.layer, layer) > 0) ||
                (hit?.scroll !== undefined && this.compareLayers(hit.scroll.layer, layer) > 0);
            if (this.dragDrop.begin(this, this.active, release, blocked, (a, b) => this.compareLayers(a, b)))
                this.active = null;
        }
        if (this.pressedNow) {
            this.focusByKey = false;
            if (this.hovered !== this.focus)
                this.focus = null;
            if (this.touch && this.pointerAt && this.resolveContextTargetAt(this.pointerAt, true, this.prevContextTargets, this.prevHits)) {
                this.touchHold = { at: this.pointerAt, since: time, fired: false };
            }
            else {
                this.touchHold = null;
            }
        }
        if (this.secondaryPressedAt) {
            // Ignore a duplicate browser contextmenu event if our touch long-press already fired for this press.
            const duplicateTouch = !!this.touchHold?.fired && this.touch;
            if (!duplicateTouch) {
                const target = this.resolveContextTargetAt(this.secondaryPressedAt, false, this.prevContextTargets, this.prevHits);
                if (target) {
                    this.contextTrigger = { targetId: target.id, at: this.secondaryPressedAt, byKey: false, opener: null };
                    if (this.touchHold) {
                        this.touchHold.fired = true;
                        this.active = null;
                        this.down = false;
                    }
                }
            }
        }
        if (this.dragDrop.dragging)
            this.touchHold = null;
        if (this.touchHold) {
            if (!this.down || !this.touch || !this.pointerAt) {
                this.touchHold = null;
            }
            else if (!this.touchHold.fired) {
                if (this.pointerAt.sub(this.touchHold.at).length() > LONG_PRESS_SLOP) {
                    this.touchHold = null;
                }
                else {
                    const elapsed = time - this.touchHold.since;
                    if (elapsed >= LONG_PRESS_WAIT) {
                        this.touchHold.fired = true;
                        const target = this.resolveContextTargetAt(this.touchHold.at, true, this.prevContextTargets, this.prevHits);
                        if (target) {
                            this.contextTrigger = { targetId: target.id, at: this.touchHold.at, byKey: false, opener: null };
                            // Release the held press so lifting the finger does not click an item under the new menu.
                            this.active = null;
                            this.down = false;
                            this.repaint = true;
                        }
                    }
                    else {
                        this.requestRepaintAfter(LONG_PRESS_WAIT - elapsed);
                    }
                }
            }
        }
        if (this.contextKeyPressed) {
            const hit = this.resolveContextTargetForFocus(this.prevContextTargets, this.prevFocusRects);
            if (hit)
                this.contextTrigger = { targetId: hit.target.id, at: hit.at, byKey: true, opener: hit.opener };
        }
        this.revealing = false;
        this.revealRect = null;
        if (this.editing)
            this.editing.seen = false;
        // Focus from a screen reader is shown and scrolled to as focus from the keyboard is.
        if (this.readerFocus !== null) {
            this.focus = this.readerFocus;
            this.focusByKey = true;
            this.revealing = true;
            this.readerFocus = null;
        }
        for (let i = this.keys.findIndex(k => k.key === 'Tab'); i >= 0; i = this.keys.findIndex(k => k.key === 'Tab')) {
            this.moveFocus(this.keys[i].shift ? -1 : 1);
            this.keys.splice(i, 1);
        }
        this.focusList = [];
        this.focusItems = [];
        this.drawn.clear();
        this.focusSeen = false;
        this.clickedId = null;
        this.frameModal = null;
        this.current = this.layer('content', 'content');
        this.paint.layer = this.current;
    }
    /**
     * Notes that the retained `widget`, a `kind` such as `Slider`, is drawn this frame. One drawn
     * in two places follows both with its springs and sizes, so it jumps; this warns once about it.
     */
    claim(widget, kind) {
        if (!this.drawn.has(widget)) {
            this.drawn.add(widget);
            return;
        }
        if (this.warned.has(widget))
            return;
        this.warned.add(widget);
        console.warn(`web-glass: one ${kind} was drawn twice in a frame. Give each place its own ${kind}; a shared one jumps between them.`);
    }
    /** Tells assistive technology what control `id` at `rect` is. Call it every frame the control shows. */
    describe(id, rect, info) {
        if (this.accessHost && !this.inert && !this.clipped(rect))
            this.nodes.push({ ...info, id, rect, layer: this.current });
    }
    /** A screen reader acted on control `id`. The control sees it in the next frame. */
    accessAction(id, action) {
        this.push({ kind: 'access', id, action });
    }
    /** Takes a screen reader's click on `id`, for a part of a control that is not registered itself, such as a tab. */
    takeAccessClick(id) {
        if (this.actions.get(id)?.kind !== 'click')
            return false;
        this.actions.delete(id);
        return true;
    }
    /** Takes the value a screen reader set on `id`, such as a slider's. */
    takeAccessValue(id) {
        const a = this.actions.get(id);
        if (a?.kind !== 'set')
            return null;
        this.actions.delete(id);
        return a.value;
    }
    /** Ends the frame, and puts what was drawn in layer order. */
    end() {
        this.dragDrop.end(this);
        if (this.editing && !this.editing.seen) {
            this.editing = null;
            this.textHost?.stop();
        }
        if (this.releasedNow || !this.down)
            this.active = null;
        if (this.focus !== null && !this.focusSeen)
            this.focus = null;
        const modal = this.frameModal;
        const popupOrder = ORDERS.indexOf('popup');
        const items = modal === null
            ? this.focusItems
            // Keep Tab inside the active modal (and any popup opened from it), excluding floating toasts.
            : this.focusItems.filter(f => this.compareLayers(f.layer, modal) >= 0 && this.layers[f.layer].order <= popupOrder);
        this.focusList = items.map(f => f.id);
        if (modal !== null && (this.focus === null || !this.focusList.includes(this.focus))) {
            if (this.focusByKey && this.focusList.length > 0) {
                // Keyboard open lands inside the modal instead of leaving focus behind the scrim.
                this.focus = this.focusList[0];
                this.repaint = true;
            }
            else if (this.focus !== null) {
                this.focus = null;
            }
        }
        if (this.editing && this.focus !== this.editing.id) {
            this.editing = null;
            this.textHost?.stop();
        }
        this.prevModal = modal;
        if (this.queued.length)
            this.repaint = true;
        const shown = [...this.layers.keys()].filter(i => this.layers[i].used === this.frameNo);
        shown.sort((a, b) => this.compareLayers(a, b));
        this.paint.order(shown);
        if (this.accessHost) {
            // Read in the order they are seen: a layer in front, such as a menu, after what is under it.
            const rank = new Map(shown.map((l, i) => [l, i]));
            const visible = modal === null
                ? this.nodes
                // Expose the modal stack plus live status announcements from toasts above it.
                : this.nodes.filter(n => this.compareLayers(n.layer, modal) >= 0 && (this.layers[n.layer].order <= popupOrder || n.role === 'status'));
            const nodes = visible.map((n, i) => ({ n, i })).sort((a, b) => (rank.get(a.n.layer) ?? 0) - (rank.get(b.n.layer) ?? 0) || a.i - b.i);
            this.accessHost.update(nodes.map(({ n }) => n), this.focus, this.focusByKey);
        }
        this.nodes = [];
        if (this.frameNo % 600 === 0) {
            for (const [id, s] of this.springs)
                if (this.frameNo - s.frame > 600)
                    this.springs.delete(id);
        }
    }
    /**
     * Eases a value of the control `id` towards `target`, for state a control without its own
     * object keeps, such as the hover of a menu item. It starts at `target` the first time.
     * Pass `null` to jump to the target and discard any previous motion.
     */
    animate(id, target, tuning) {
        let s = this.springs.get(id);
        if (!s)
            this.springs.set(id, (s = { spring: new Spring(target), frame: 0 }));
        s.frame = this.frameNo;
        if (tuning === null)
            s.spring.set(target);
        else if (s.spring.step(target, tuning, this.dt))
            this.repaint = true;
        return s.spring.value;
    }
    /** Returns the number of the layer `id` at `order`, made on first use. */
    layer(id, order) {
        let i = this.layers.findIndex(l => l.id === id);
        if (i < 0) {
            i = this.layers.length;
            this.layers.push({ id, order: 0, z: 0, used: 0 });
        }
        const l = this.layers[i];
        // A layer that shows again goes to the front of its order.
        if (l.used + 1 < this.frameNo)
            l.z = ++this.zTop;
        l.order = ORDERS.indexOf(order);
        l.used = this.frameNo;
        return i;
    }
    /** Runs `f` with everything it registers and draws on `layer`. */
    withLayer(layer, f) {
        const [oldLayer, oldPaint] = [this.current, this.paint.layer];
        const oldClip = this.focusClip;
        if (layer !== oldLayer)
            this.focusClip = null;
        this.current = layer;
        this.paint.layer = layer;
        try {
            return f();
        }
        finally {
            this.focusClip = oldClip;
            this.current = oldLayer;
            this.paint.layer = oldPaint;
        }
    }
    /** Raises `layer` to the front of its order. */
    raiseLayer(layer) {
        const l = this.layers[layer];
        if (!l)
            return;
        l.z = ++this.zTop;
        this.repaint = true;
    }
    /**
     * Whether `p` hits a context menu target or an open popup from the last frame, so the DOM
     * bridge knows when to suppress the browser's own context menu.
     */
    hasContextTargetAt(p) {
        if (this.resolveContextTargetAt(p, false, this.contextTargets, this.hits))
            return true;
        const popupOrder = ORDERS.indexOf('popup');
        let topLayer = -1;
        for (const h of this.hits) {
            if (h.rect.contains(p) && (topLayer < 0 || this.compareLayers(h.layer, topLayer) >= 0))
                topLayer = h.layer;
        }
        return topLayer >= 0 && this.layers[topLayer].order === popupOrder;
    }
    /**
     * Registers `rect` as context menu target `id` on the current layer and returns the trigger
     * when this target was opened by right-click, touch long-press, Shift+F10 or ContextMenu key.
     */
    contextTarget(id, rect, controlId = null, clip = Rect.EVERYTHING) {
        if (this.inert)
            return null;
        const visible = rect.intersect(clip);
        if (visible.width() > 0 && visible.height() > 0) {
            this.contextTargets.push({ id, controlId, rect: visible, layer: this.current });
        }
        if (this.contextTrigger?.targetId !== id)
            return null;
        const trigger = this.contextTrigger;
        this.contextTrigger = null;
        this.repaint = true;
        return { at: trigger.at, byKey: trigger.byKey, opener: trigger.opener };
    }
    /** Last known pointer position in points, or `null`. */
    pointer() {
        return this.pointerAt;
    }
    /** Whether a secondary click landed outside `rect` this frame. */
    secondaryPressedOutside(rect) {
        return !!this.secondaryPressedAt && !rect.contains(this.secondaryPressedAt);
    }
    /**
     * Whether the topmost control at `p` in the last frame is a text field. The DOM bridge asks
     * this within the press, as a phone opens its keyboard only for an input focused right then.
     */
    textFieldAt(p) {
        let top = -1;
        for (let i = 0; i < this.hits.length; i++) {
            const h = this.hits[i];
            if (!h.scroll && h.rect.contains(p) && (top < 0 || this.compareLayers(h.layer, this.hits[top].layer) >= 0))
                top = i;
        }
        return top >= 0 ? (this.hits[top].text ?? null) : null;
    }
    /** Gives keyboard focus to `id`, or takes it away with `null`. `byKey` shows the focus ring and moves screen reader focus. */
    setFocus(id, byKey) {
        const nextKey = id === null ? false : (byKey ?? this.focusByKey);
        if (this.focus !== id || this.focusByKey !== nextKey)
            this.repaint = true;
        this.focus = id;
        // Given by a control drawn this frame, which may have passed focusable() already.
        this.focusSeen = id !== null;
        this.focusByKey = nextKey;
        if (id !== null && byKey)
            this.revealing = true;
    }
    /** Control that currently has focus, or `null`. */
    focused() {
        return this.focus;
    }
    /** Whether current focus came from the keyboard or a screen reader. */
    isFocusByKey() {
        return this.focusByKey;
    }
    /** Control clicked this frame, or `null`. */
    lastClicked() {
        return this.clickedId;
    }
    /** Marks `layer` as an active modal this frame, trapping Tab and screen readers above it. */
    modalLayer(layer) {
        if (this.frameModal === null || this.compareLayers(layer, this.frameModal) > 0)
            this.frameModal = layer;
    }
    /** @internal */
    get isInert() {
        return this.inert;
    }
    /** Runs `f` with everything it draws painted normally, but ignored by input, Tab and screen readers. */
    withInert(f) {
        const old = this.inert;
        this.inert = true;
        try {
            return f();
        }
        finally {
            this.inert = old;
        }
    }
    /** Drops hits, Tab stops and screen reader nodes added on `layer` this frame, when a modal just closed. */
    clearLayer(layer) {
        this.dragDrop.clearLayer(layer);
        this.hits = this.hits.filter(h => h.layer !== layer);
        this.contextTargets = this.contextTargets.filter(t => t.layer !== layer);
        this.focusItems = this.focusItems.filter(f => f.layer !== layer);
        this.nodes = this.nodes.filter(n => n.layer !== layer);
    }
    /** Whether no other open modal sat above `layer` in the last frame. */
    isTopModal(layer) {
        return this.prevModal === null || this.compareLayers(layer, this.prevModal) >= 0;
    }
    /** Takes what the text host reported for the text field `id` since the last frame. */
    takeTextInput(id) {
        const t = this.typed;
        if (!t || t.id !== id)
            return null;
        this.typed = null;
        return t;
    }
    /** Has the text host edit `value` for the focused text field `id`. Call it every frame it has focus. */
    editText(id, value, anchor, caret, at, kind) {
        this.editing = { id, seen: true };
        this.textHost?.edit(value, anchor, caret, at, kind);
    }
    /** Whether the pointer went down this frame outside `rect`, as a click that closes a popup. */
    pressedOutside(rect) {
        return this.pressedNow && !!this.pointerAt && !rect.contains(this.pointerAt);
    }
    /** Registers `rect` as control `id` for this frame and returns how it was used. */
    interact(id, rect, sense, clip = Rect.EVERYTHING, text, finger) {
        if (this.inert || this.clipped(rect)) {
            return {
                id, rect, hovered: false, held: false, pressed: false, released: false,
                clicked: false, focused: false, delta: Vec2.ZERO, pointer: null,
            };
        }
        const visible = rect.intersect(clip);
        if (visible.width() > 0 && visible.height() > 0)
            this.hits.push({ id, rect: visible, sense, layer: this.current, text, finger: finger?.intersect(clip) });
        const hovered = this.hovered === id && (this.active === null || this.active === id);
        const held = this.active === id && (this.down || this.releasedNow);
        const focused = this.focus === id;
        const keyClick = focused && this.focusByKey && (sense === 'click' || sense === 'press') && (this.takeKey('Enter') || this.takeKey('Space'));
        const accessClick = (sense === 'click' || sense === 'press') && this.takeAccessClick(id);
        const pointerClick = sense === 'press' ? held && this.pressedNow : sense !== 'hover' && held && this.releasedOver === id;
        const clicked = pointerClick || keyClick || accessClick;
        if (clicked)
            this.clickedId = id;
        // The app reacts to a click after this frame has drawn what it showed before, so the next
        // frame has to follow without waiting for more input.
        if (clicked || (held && this.releasedNow))
            this.repaint = true;
        return {
            id,
            rect,
            hovered,
            held: held && this.down,
            pressed: held && this.pressedNow,
            released: held && this.releasedNow,
            clicked,
            focused,
            delta: held ? this.delta : Vec2.ZERO,
            pointer: this.pointerAt,
        };
    }
    /**
     * Registers `rect` as the scroll area `id` and returns how far the wheel scrolled it this
     * frame. Register it before its content, so the content takes the pointer.
     */
    scrollArea(id, rect, clip = Rect.EVERYTHING, axis = 'both') {
        const visible = rect.intersect(clip);
        if (visible.width() > 0 && visible.height() > 0)
            this.hits.push({ id, rect: visible, sense: 'drag', scroll: axis, layer: this.current });
        const held = this.active === id && (this.down || this.releasedNow);
        return {
            wheel: this.wheelDelta === Vec2.ZERO ? Vec2.ZERO :
                vec2(this.scrollX === id ? this.wheelDelta.x : 0, this.scrollY === id ? this.wheelDelta.y : 0),
            pressed: held && (this.pressedNow || this.swipeStarted),
            held: held && this.down,
            released: held && this.releasedNow,
            pointer: this.pointerAt,
        };
    }
    /** A mark to pass to {@link Context.takeReveal} after laying out the content of a scroll area. */
    revealMark() {
        return this.revealed;
    }
    /**
     * The rectangle of the control that keyboard focus just moved to, for the scroll area around it
     * to bring into view, if that control was added after `mark`: inside the area, not before it.
     * A nested area can pass its viewport on to its parent for reveal.
     */
    takeReveal(mark, viewport) {
        if (this.revealed === mark)
            return null;
        const r = this.revealRect;
        this.revealRect = r && viewport ? viewport : null;
        return r;
    }
    /** Where the pointer went down last. */
    pressOrigin() {
        return this.origin;
    }
    /** How many presses in a row the last one was: 2 for a double click, 3 for a triple. */
    pressCount() {
        return this.presses;
    }
    /** Whether the pointer is down. */
    isPointerDown() {
        return this.down;
    }
    /**
     * Seconds `id` has been hovered without a break, for a tooltip. Call it every frame it is
     * hovered; a frame without the call starts the count again.
     */
    hoveredFor(id) {
        const t = this.tip;
        if (t.id !== id || t.frame + 1 < this.frameNo) {
            t.id = id;
            t.since = this.now();
        }
        t.frame = this.frameNo;
        return this.now() - t.since;
    }
    /** Whether the pointer that went down last is a finger. */
    isTouch() {
        return this.touch;
    }
    /** Seconds, as given to {@link Context.begin}. */
    now() {
        return this.time ?? 0;
    }
    withFocusClip(bounds, f, scrollX = false, scrollY = false) {
        const old = this.focusClip;
        if (!old && (scrollX || scrollY))
            return f();
        const clip = old ? old.intersect(bounds) : bounds;
        // Only a scrollable axis can bring offscreen controls back into view.
        this.focusClip = (scrollX || scrollY) && clip.isPositive()
            ? new Rect(vec2(scrollX ? -Infinity : clip.min.x, scrollY ? -Infinity : clip.min.y), vec2(scrollX ? Infinity : clip.max.x, scrollY ? Infinity : clip.max.y))
            : clip;
        try {
            return f();
        }
        finally {
            this.focusClip = old;
        }
    }
    clipped(rect) {
        const clip = this.focusClip;
        return clip !== null && (!clip.isPositive() || !clip.intersects(rect));
    }
    /** Puts `id`, drawn at `rect`, in the Tab order of this frame. */
    focusable(id, rect) {
        if (this.inert || (rect && this.clipped(rect)))
            return;
        this.focusItems.push({ id, layer: this.current });
        if (rect)
            this.focusRects.set(id, { rect, layer: this.current });
        if (this.focus !== id)
            return;
        this.focusSeen = true;
        if (this.revealing && rect) {
            this.revealRect = rect;
            this.revealed++;
        }
    }
    /** Whether `id` has focus from the keyboard, so it should show a focus ring. */
    showsFocus(id) {
        return this.focus === id && this.focusByKey;
    }
    /** Takes a key pressed since the last frame, so no other control gets it. */
    takeKey(key) {
        return this.takeKeyPress(key) !== null;
    }
    /** Like {@link Context.takeKey}, and tells whether Shift was held, as for extending a selection. */
    takeKeyPress(key) {
        const i = this.keys.findIndex(k => k.key === key);
        if (i < 0)
            return null;
        return this.keys.splice(i, 1)[0];
    }
    /** Asks for another frame, for an animation that is still running. */
    requestRepaint() {
        this.repaint = true;
    }
    /** Asks for a frame `seconds` from now, for something that changes after a pause. */
    requestRepaintAfter(seconds) {
        this.repaintAt = Math.min(this.repaintAt, this.now() + Math.max(seconds, 0));
    }
    /** Whether anything asked for another frame: an animation, a click, or input that came in. */
    wantsRepaint() {
        return this.repaint || this.adapter.moving();
    }
    /** Seconds until the next frame is wanted: 0 for right away, `Infinity` for none until input. */
    nextRepaint() {
        return this.wantsRepaint() ? 0 : Math.max(this.repaintAt - this.now(), 0);
    }
    /** @internal The size a row or column of `id` took in the last frame. */
    sizeOf(id) {
        return this.sizes.get(id);
    }
    /** @internal */
    remember(id, size) {
        const old = this.sizes.get(id);
        if (!old || Math.abs(old.x - size.x) + Math.abs(old.y - size.y) > 0.5) {
            // Laid out from a stale size this frame: the next one has to fix it.
            this.repaint = true;
            this.sizes.set(id, size);
        }
    }
    hitAt(p) {
        // The topmost control under the pointer, and the topmost scroll area: of the highest layer,
        // then registered last, which is drawn on top and is the innermost.
        let top = -1;
        let area = -1;
        const hits = this.prevHits;
        for (let i = 0; i < hits.length; i++) {
            const h = hits[i];
            if (!(this.touch && h.finger ? h.finger : h.rect).contains(p))
                continue;
            if (h.scroll) {
                if (area < 0 || this.compareLayers(h.layer, hits[area].layer) >= 0)
                    area = i;
            }
            else {
                const previous = hits[top];
                // Table rows highlight on hover but must not cover the scrollbar drawn over them.
                if (previous?.finger && previous.layer === h.layer && h.sense === 'hover')
                    continue;
                if (!previous || this.compareLayers(h.layer, previous.layer) >= 0)
                    top = i;
            }
        }
        return { control: hits[top], scroll: hits[area], top, area };
    }
    // Negative when layer `a` is below layer `b`.
    compareLayers(a, b) {
        const la = this.layers[a];
        const lb = this.layers[b];
        // Unraised layers can tie. Hit testing must break that tie just as painting does.
        return la.order - lb.order || la.z - lb.z || a - b;
    }
    resolveContextTargetAt(p, forTouch, targets, hits) {
        let topHitLayer = -1;
        let topControl = null;
        for (const h of hits) {
            if (!h.rect.contains(p))
                continue;
            if (topHitLayer < 0 || this.compareLayers(h.layer, topHitLayer) >= 0)
                topHitLayer = h.layer;
            if (!h.scroll && (!topControl || this.compareLayers(h.layer, topControl.layer) >= 0))
                topControl = h;
        }
        let best = null;
        for (const t of targets) {
            if (!t.rect.contains(p))
                continue;
            if (!best || this.compareLayers(t.layer, best.layer) >= 0)
                best = t;
        }
        if (!best)
            return null;
        if (topHitLayer >= 0 && this.compareLayers(topHitLayer, best.layer) > 0)
            return null;
        // Touch long-press yields to interactive child controls (such as a held stepper) without their own menu.
        if (forTouch && topControl && topControl.layer === best.layer && topControl.sense !== 'hover' && topControl.id !== best.controlId) {
            return null;
        }
        return best;
    }
    resolveContextTargetForFocus(targets, rects) {
        if (this.focus === null)
            return null;
        const info = rects.get(this.focus);
        if (!info)
            return null;
        if (this.prevModal !== null && this.compareLayers(info.layer, this.prevModal) < 0)
            return null;
        let direct = null;
        let enclosing = null;
        const center = info.rect.center();
        for (const t of targets) {
            if (t.controlId === this.focus)
                direct = t;
            else if (t.layer === info.layer && t.rect.contains(center))
                enclosing = t;
        }
        const target = direct ?? enclosing;
        return target ? { target, at: center, opener: this.focus } : null;
    }
    // Read from the last frame's controls, as the page has to know before the key's default runs.
    tabLeaves(back) {
        // An open modal keeps Tab cycling inside itself instead of leaving to the page.
        if (this.prevModal !== null)
            return false;
        const list = this.focusList;
        if (!list.length)
            return true;
        const at = this.focus === null ? -1 : list.indexOf(this.focus);
        return at >= 0 && at === (back ? 0 : list.length - 1);
    }
    moveFocus(direction) {
        const list = this.focusList;
        if (!list.length)
            return;
        const at = this.focus === null ? -1 : list.indexOf(this.focus);
        const next = at < 0 ? (direction > 0 ? 0 : list.length - 1) : (at + direction + list.length) % list.length;
        this.focus = list[next];
        this.focusByKey = true;
        this.revealing = true;
    }
    applyInput() {
        this.pressedNow = false;
        this.releasedNow = false;
        this.secondaryPressedAt = null;
        this.contextKeyPressed = false;
        this.keys = [];
        this.actions.clear();
        this.wheelDelta = Vec2.ZERO;
        let before = this.pointerAt;
        let release = null;
        for (const e of this.queued) {
            switch (e.kind) {
                case 'move':
                    this.pointerAt = e.p;
                    break;
                case 'down': {
                    const again = this.time !== null && this.time - this.lastPress < DOUBLE_PRESS && e.p.sub(this.origin).length() < 6;
                    this.presses = again ? this.presses + 1 : 1;
                    this.lastPress = this.time ?? 0;
                    this.pointerAt = e.p;
                    before = e.p;
                    release = null;
                    this.origin = e.p;
                    this.touch = e.touch;
                    this.down = true;
                    this.pressedNow = true;
                    break;
                }
                case 'wheel':
                    this.pointerAt = e.p;
                    this.wheelDelta = this.wheelDelta.add(e.delta);
                    break;
                case 'up':
                    this.pointerAt = e.p;
                    if (this.down) {
                        release = e.p;
                        this.releasedNow = true;
                    }
                    this.down = false;
                    break;
                case 'secondary':
                    this.pointerAt = e.p;
                    this.secondaryPressedAt = e.p;
                    break;
                case 'contextKey':
                    this.contextKeyPressed = true;
                    break;
                case 'cancel':
                    this.dragDrop.cancel();
                    // Lets go of what was held without a click: nothing is under a pointer that is gone.
                    this.down = false;
                    this.active = null;
                    this.pointerAt = null;
                    this.touchHold = null;
                    break;
                case 'key':
                    this.keys.push({ key: e.key, shift: e.shift });
                    break;
                case 'text':
                    if (this.editing)
                        this.typed = { id: this.editing.id, value: e.value, anchor: e.anchor, caret: e.caret };
                    break;
                case 'access':
                    if (e.action.kind === 'focus')
                        this.readerFocus = e.id;
                    else
                        this.actions.set(e.id, e.action);
                    break;
                case 'textBlur':
                    if (this.editing && this.focus === this.editing.id)
                        this.focus = null;
                    break;
                case 'enter':
                    this.focus = null;
                    this.keys.push({ key: 'Tab', shift: e.back });
                    break;
                case 'leave':
                    if (this.dragDrop.dragging)
                        this.active = null;
                    this.dragDrop.cancel();
                    this.focus = null;
                    this.focusByKey = false;
            }
        }
        this.queued = [];
        // Hover can keep moving after release while a frame is pending.
        const end = release ?? this.pointerAt;
        this.delta = before && end ? end.sub(before) : Vec2.ZERO;
        return release;
    }
}
// DOM key names to the keys the context handles.
const KEYS = {
    Tab: 'Tab', Enter: 'Enter', ' ': 'Space', Escape: 'Escape',
    ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight', ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown',
    Home: 'Home', End: 'End', ContextMenu: 'ContextMenu',
};
