/**
 * Feeds a canvas's pointer events and the page's keys to a {@link Context}, gives its text
 * fields a hidden native input to type into, and mirrors its controls as elements for screen
 * readers. Positions are in CSS pixels from the canvas's top
 * left, which are the context's points.
 */
import { vec2 } from '../geometry.js';
/**
 * A text host on an `<input>`, or a `<textarea>` for several lines, kept out of sight over the
 * caret so the IME's window opens next to it. The browser does the editing, the control only
 * draws the result.
 */
class InputHost {
    input = document.createElement('input');
    area = document.createElement('textarea');
    last = { value: '', anchor: 0, caret: 0 };
    canvas;
    ctx;
    release;
    constructor(canvas, ctx, release) {
        this.canvas = canvas;
        this.ctx = ctx;
        this.release = release;
        this.input.autocomplete = 'off';
        // Off, so its lines are only the ones the text breaks itself; the control wraps the rest.
        this.area.wrap = 'off';
        this.setUp(this.input, false);
        this.setUp(this.area, true);
        document.addEventListener('selectionchange', this.report);
    }
    /** The element that edits `kind`. */
    element(kind) {
        return kind === 'lines' ? this.area : this.input;
    }
    edit(value, anchor, caret, at, kind) {
        const i = this.element(kind);
        if (i instanceof HTMLInputElement) {
            const type = kind === 'password' ? 'password' : 'text';
            if (i.type !== type)
                i.type = type;
        }
        if (i.value !== value)
            i.value = value;
        const [start, end, dir] = anchor <= caret ? [anchor, caret, 'forward'] : [caret, anchor, 'backward'];
        if (i.selectionStart !== start || i.selectionEnd !== end || i.selectionDirection !== dir)
            i.setSelectionRange(start, end, dir);
        this.last = { value, anchor, caret };
        const r = this.canvas.getBoundingClientRect();
        i.style.left = `${r.left + at.min.x}px`;
        i.style.top = `${r.top + at.min.y}px`;
        if (document.activeElement !== i)
            i.focus({ preventScroll: true });
    }
    // Focus goes back to the canvas, so the keys keep reaching the controls.
    stop() {
        if (this.focused())
            this.release();
    }
    /** Whether `node` is one of the elements that edit text. */
    has(node) {
        return node === this.input || node === this.area;
    }
    remove() {
        document.removeEventListener('selectionchange', this.report);
        this.input.remove();
        this.area.remove();
    }
    setUp(i, lines) {
        const ctx = this.ctx;
        i.spellcheck = false;
        // Read only while it edits, when the mirror has given it the text box's name.
        i.setAttribute('aria-hidden', 'true');
        i.addEventListener('focus', () => i.removeAttribute('aria-hidden'));
        // 16 px keeps phones from zooming into it.
        Object.assign(i.style, {
            position: 'fixed', left: '0', top: '0', width: '1px', height: '16px', padding: '0', border: '0',
            opacity: '0', pointerEvents: 'none', fontSize: '16px', caretColor: 'transparent', resize: 'none', overflow: 'hidden',
        });
        // Out of the page's tab order, which reaches the controls through the canvas.
        i.tabIndex = -1;
        this.canvas.after(i);
        i.addEventListener('input', this.report);
        i.addEventListener('select', this.report);
        let keyMenuAt = -Infinity;
        i.addEventListener('keydown', e => {
            // Keys that move between controls go to the context; the rest edit the text. None reach
            // the page, whose shortcuts would fire while typing.
            e.stopPropagation();
            const plain = !e.altKey && !e.ctrlKey && !e.metaKey;
            // The textarea's own lines are not the ones drawn, so the control moves between them.
            const moves = lines && plain && (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'Home' || e.key === 'End');
            const contextKey = plain && (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey));
            if (e.key === 'Tab' || e.key === 'Escape' || (e.key === 'Enter' && !lines) || moves || contextKey) {
                if (ctx.keyDown(e.key, e.shiftKey)) {
                    if (contextKey)
                        keyMenuAt = performance.now();
                    e.preventDefault();
                }
                else if (!contextKey)
                    skipCanvas(this.canvas);
            }
            // Arrows and Home move the selection after this event.
            setTimeout(this.report);
        });
        i.addEventListener('contextmenu', e => {
            if (performance.now() - keyMenuAt < 100)
                e.preventDefault();
        });
        i.addEventListener('blur', e => {
            i.setAttribute('aria-hidden', 'true');
            // Leaving the window keeps the control focused for when it comes back, and so does a move
            // to the other element, from a text field to a text area.
            if (document.hasFocus() && e.relatedTarget !== this.input && e.relatedTarget !== this.area)
                ctx.textBlur();
        });
    }
    focused() {
        const a = document.activeElement;
        return a === this.input ? this.input : a === this.area ? this.area : null;
    }
    report = () => {
        const i = this.focused();
        if (!i)
            return;
        const start = i.selectionStart ?? 0;
        const end = i.selectionEnd ?? 0;
        const [anchor, caret] = i.selectionDirection === 'backward' ? [end, start] : [start, end];
        const l = this.last;
        if (i.value === l.value && anchor === l.anchor && caret === l.caret)
            return;
        this.last = { value: i.value, anchor, caret };
        this.ctx.textInput(i.value, anchor, caret);
    };
}
// A Tab out of the controls would land on the canvas, which leads back in, so the move skips it.
function skipCanvas(canvas) {
    const was = canvas.tabIndex;
    canvas.tabIndex = -1;
    setTimeout(() => { canvas.tabIndex = was; });
}
/**
 * Mirrors the controls as see-through elements over the canvas, each where its control is drawn,
 * so a screen reader reads them, a finger exploring the screen finds them, and what the reader
 * does to them comes back to the controls.
 */
class AccessMirror {
    root = document.createElement('div');
    elements = new Map();
    focus = null;
    savedCursor = null;
    focusNode = null;
    canvas;
    ctx;
    host;
    release;
    constructor(canvas, ctx, host, release) {
        this.canvas = canvas;
        this.ctx = ctx;
        this.host = host;
        this.release = release;
        // Opacity 0 rather than hidden, which would take the elements out of what a screen reader reads.
        Object.assign(this.root.style, { position: 'fixed', overflow: 'hidden', opacity: '0', pointerEvents: 'none' });
        canvas.after(this.root);
    }
    update(nodes, focus, byKey) {
        if (this.ctx.cursor) {
            this.savedCursor ??= this.canvas.style.cursor;
            this.canvas.style.cursor = this.ctx.cursor;
        }
        else
            this.restoreCursor();
        const c = this.canvas.getBoundingClientRect();
        setStyle(this.root, { left: `${c.left}px`, top: `${c.top}px`, width: `${c.width}px`, height: `${c.height}px` });
        const seen = new Set();
        let before = null;
        for (const n of nodes) {
            seen.add(n.id);
            const el = this.element(n);
            // Kept in reading order, moving only what is out of place.
            const next = before ? before.nextElementSibling : this.root.firstElementChild;
            // Moving the focused node blurs it. Reorder its siblings around it as rows change.
            if (next !== el && el !== document.activeElement)
                this.root.insertBefore(el, next);
            before = el;
            this.fill(el, n);
        }
        // Groups own their parts via aria-owns; a combobox points at its open listbox via aria-controls.
        for (const n of nodes) {
            const el = this.elements.get(n.id).el;
            const ids = n.owns ? n.owns.map(id => this.elements.get(id)?.el.id).filter(id => !!id) : [];
            const joined = ids.join(' ') || null;
            if (n.role === 'combobox') {
                setAttr(el, 'aria-controls', joined);
                setAttr(el, 'aria-owns', null);
            }
            else {
                setAttr(el, 'aria-owns', joined);
                setAttr(el, 'aria-controls', null);
            }
        }
        // Move DOM focus to the target node before removing old nodes so removing a focused option
        // does not fire a spurious focusout to document.body and drop context focus.
        const node = nodes.find(n => n.id === focus) ?? nodes.find(n => n.checked && n.id.startsWith(`${focus}#`));
        if (node?.role === 'textbox')
            this.host.element(node.multiline ? 'lines' : 'line').ariaLabel = node.label;
        const moved = node?.id !== this.focusNode;
        this.focus = focus;
        this.focusNode = node?.id ?? null;
        if (moved && byKey && node && node.role !== 'textbox')
            this.elements.get(node.id)?.el.focus({ preventScroll: true });
        let removedFocused = false;
        for (const [id, { el }] of this.elements) {
            if (seen.has(id))
                continue;
            if (document.activeElement === el)
                removedFocused = true;
            el.remove();
            this.elements.delete(id);
        }
        // Keep keys reaching the canvas if the focused mirror element vanished (such as a closing modal).
        if (removedFocused && !this.host.has(document.activeElement))
            this.release();
    }
    remove() {
        this.restoreCursor();
        this.root.remove();
    }
    restoreCursor() {
        if (this.savedCursor === null)
            return;
        this.canvas.style.cursor = this.savedCursor;
        this.savedCursor = null;
    }
    // The element of `n`, made again when its role changes.
    element(n) {
        const known = this.elements.get(n.id);
        if (known && known.role === n.role)
            return known.el;
        known?.el.remove();
        const id = n.id;
        const ctx = this.ctx;
        let el;
        if (n.role === 'spinbutton') {
            // Chrome replaces aria-valuetext on a native number input with its raw number.
            el = document.createElement('input');
            el.tabIndex = -1;
            el.addEventListener('beforeinput', e => e.preventDefault());
        }
        else if (n.role === 'slider') {
            const input = document.createElement('input');
            input.type = 'range';
            // Like every mirror element, reached through the canvas rather than the page's tab order.
            input.tabIndex = -1;
            input.addEventListener('input', () => ctx.accessAction(id, { kind: 'set', value: Number(input.value) }));
            el = input;
        }
        else if (n.role === 'text' || n.role === 'progressbar' || n.role === 'meter' || n.role === 'img' || n.role === 'dialog' || n.role === 'alertdialog' || n.role === 'status' || n.role === 'radiogroup' || n.role === 'tablist' || n.role === 'listbox' || n.role === 'menu'
            || n.role === 'table' || n.role === 'row' || n.role === 'columnheader' || n.role === 'cell') {
            el = document.createElement('div');
        }
        else {
            el = document.createElement(n.role === 'textbox' || n.role === 'option' ? 'div' : 'button');
            el.tabIndex = -1;
            el.addEventListener('click', () => ctx.accessAction(id, { kind: n.role === 'textbox' ? 'focus' : 'click' }));
        }
        if (n.role !== 'text' && n.role !== 'slider' && n.role !== 'button')
            el.setAttribute('role', n.role);
        const whole = id.split('#')[0];
        el.addEventListener('focus', () => {
            if (this.focus !== whole)
                ctx.accessAction(whole, { kind: 'focus' });
        });
        Object.assign(el.style, { position: 'absolute', margin: '0', padding: '0', border: '0', overflow: 'hidden', whiteSpace: 'nowrap' });
        el.id = `web-glass-${++elementSerial}`;
        this.elements.set(id, { el, role: n.role });
        return el;
    }
    // Brings `el` up to date with `n`, writing only what changed.
    fill(el, n) {
        const r = n.rect;
        setStyle(el, { left: `${r.min.x}px`, top: `${r.min.y}px`, width: `${r.width()}px`, height: `${r.height()}px` });
        if (el instanceof HTMLInputElement && n.role === 'spinbutton') {
            const text = n.valueText ?? String(n.value);
            if (el.value !== text)
                el.value = text;
        }
        else if (el instanceof HTMLInputElement) {
            setAttr(el, 'min', String(n.min ?? 0));
            setAttr(el, 'max', String(n.max ?? 1));
            setAttr(el, 'step', n.step === undefined ? 'any' : String(n.step));
            if (el.value !== String(n.value))
                el.value = String(n.value ?? 0);
            setAttr(el, 'aria-label', n.label || null);
            setAttr(el, 'aria-valuetext', n.valueText ?? null);
            return;
        }
        if (n.role === 'spinbutton') {
            setAttr(el, 'aria-label', n.label || null);
            setAttr(el, 'aria-valuemin', String(n.min));
            setAttr(el, 'aria-valuemax', String(n.max));
            setAttr(el, 'aria-valuenow', String(n.value));
            setAttr(el, 'aria-valuetext', n.valueText ?? null);
            return;
        }
        const dialog = n.role === 'dialog' || n.role === 'alertdialog';
        const group = n.role === 'radiogroup' || n.role === 'tablist' || n.role === 'listbox' || n.role === 'menu' || n.role === 'table' || n.role === 'row';
        const combobox = n.role === 'combobox';
        const text = n.role === 'textbox' ? (n.text ?? '')
            : combobox ? (n.valueText ?? n.label)
                : n.role === 'img' || dialog || group ? '' : n.label;
        if (el.textContent !== text)
            el.textContent = text;
        const named = n.role === 'textbox' || n.role === 'img' || dialog || group
            || (combobox && !!n.label && n.label !== n.valueText)
            || n.role === 'progressbar' || n.role === 'meter';
        setAttr(el, 'aria-label', named ? n.label || null : null);
        setAttr(el, 'aria-haspopup', combobox ? 'listbox' : null);
        setAttr(el, 'aria-modal', dialog && n.modal !== false ? 'true' : null);
        setAttr(el, 'aria-live', n.role === 'status' ? 'polite' : null);
        setAttr(el, 'aria-atomic', n.role === 'status' ? 'true' : null);
        const checks = n.role === 'checkbox' || n.role === 'radio' || n.role === 'switch' || n.role === 'menuitemcheckbox';
        setAttr(el, 'aria-checked', checks ? String(!!n.checked) : null);
        setAttr(el, 'aria-selected', n.role === 'tab' || n.role === 'option' ? String(!!n.checked) : null);
        setAttr(el, 'aria-expanded', n.expanded === undefined ? null : String(n.expanded));
        setAttr(el, 'aria-multiline', n.multiline ? 'true' : null);
        if (n.role === 'progressbar' || n.role === 'meter') {
            setAttr(el, 'aria-valuemin', '0');
            setAttr(el, 'aria-valuemax', '100');
            setAttr(el, 'aria-valuenow', n.value === undefined ? null : String(Math.round(n.value * 100)));
        }
    }
}
let elementSerial = 0;
function setStyle(el, style) {
    for (const [k, v] of Object.entries(style))
        if (el.style.getPropertyValue(k) !== v)
            el.style.setProperty(k, v);
}
function setAttr(el, name, value) {
    if (value === null) {
        if (el.hasAttribute(name))
            el.removeAttribute(name);
    }
    else if (el.getAttribute(name) !== value)
        el.setAttribute(name, value);
}
/** Starts listening and returns a function that stops. */
export function listen(canvas, ctx) {
    // Tab reaches the controls through the canvas. Focusing it ourselves is no entry from the page.
    const tabbable = !canvas.hasAttribute('tabindex');
    if (tabbable)
        canvas.tabIndex = 0;
    let quiet = false;
    const focusCanvas = () => {
        quiet = true;
        canvas.focus({ preventScroll: true });
        quiet = false;
    };
    const host = new InputHost(canvas, ctx, focusCanvas);
    ctx.textHost = host;
    const mirror = new AccessMirror(canvas, ctx, host, focusCanvas);
    ctx.accessHost = mirror;
    const at = (e) => {
        const r = canvas.getBoundingClientRect();
        return vec2(e.clientX - r.left, e.clientY - r.top);
    };
    const down = (e) => {
        if (e.button !== 0)
            return;
        // Captured, so a drag keeps its control when it leaves the canvas.
        canvas.setPointerCapture(e.pointerId);
        // A phone opens its keyboard only for an input focused within the press itself.
        const text = ctx.textFieldAt(at(e));
        if (text)
            host.element(text).focus({ preventScroll: true });
        // Keys go to the canvas from now on. An edit in progress keeps its input until the context ends it.
        else if (!host.has(document.activeElement) && document.activeElement !== canvas)
            focusCanvas();
        // A finger or pen drags scroll areas; a mouse uses the wheel and the scroll bar.
        ctx.pointerDown(at(e), e.pointerType !== 'mouse');
    };
    const move = (e) => ctx.pointerMove(at(e));
    const up = (e) => {
        if (e.button === 0)
            ctx.pointerUp(at(e));
    };
    const cancel = () => ctx.pointerCancel();
    const wheel = (e) => {
        // Ctrl with the wheel is the browser's zoom, and a pinch on a trackpad arrives as it.
        if (e.ctrlKey)
            return;
        // Some browsers already translate Shift+wheel into a horizontal delta.
        const shift = e.shiftKey && e.deltaX === 0;
        const page = e.deltaMode === WheelEvent.DOM_DELTA_PAGE;
        const unit = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
        ctx.wheel(vec2((shift ? e.deltaY : e.deltaX) * (page ? canvas.clientWidth : unit), shift ? 0 : e.deltaY * (page ? canvas.clientHeight : unit)), at(e));
        e.preventDefault();
    };
    // While the canvas or a mirror element has focus, Tab, Space and arrows are the controls', not the page's.
    let keyMenuAt = -Infinity;
    const key = (e) => {
        if (e.altKey || e.ctrlKey || e.metaKey)
            return;
        const role = e.target instanceof HTMLElement ? e.target.getAttribute('role') : null;
        if ((e.key === 'Home' || e.key === 'End') && role !== 'spinbutton' && role !== 'option' && role !== 'menuitem' && role !== 'menuitemcheckbox')
            return;
        if (ctx.keyDown(e.key, e.shiftKey)) {
            if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))
                keyMenuAt = performance.now();
            e.preventDefault();
        }
        else if (e.key === 'Tab')
            skipCanvas(canvas);
    };
    const contextMenu = (e) => {
        // Suppress the trailing browser contextmenu event after Shift+F10 or the ContextMenu key.
        if (performance.now() - keyMenuAt < 100) {
            e.preventDefault();
            return;
        }
        const pointerType = 'pointerType' in e ? String(e.pointerType) : '';
        if (pointerType === '' && e.button === 0) {
            if (ctx.keyDown('ContextMenu', false))
                e.preventDefault();
            return;
        }
        const p = at(e);
        if (ctx.hasContextTargetAt(p)) {
            e.preventDefault();
            if (!host.has(document.activeElement) && document.activeElement !== canvas)
                focusCanvas();
        }
        ctx.secondaryClick(p);
    };
    const focusIn = (e) => {
        if (quiet)
            return;
        // Shift+Tab from what follows the canvas comes in at the last control.
        const from = e.relatedTarget;
        ctx.focusIn(from instanceof Node && (canvas.compareDocumentPosition(from) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
    };
    const focusOut = (e) => {
        const to = e.relatedTarget;
        const inside = to === canvas || host.has(to) || (to instanceof Node && mirror.root.contains(to));
        // Leaving the window keeps the focus for when it comes back.
        if (document.hasFocus() && !inside)
            ctx.focusOut();
    };
    // Keeps the hidden input focused through a press on the canvas; the context decides focus.
    const keepFocus = (e) => e.preventDefault();
    canvas.addEventListener('mousedown', keepFocus);
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', cancel);
    canvas.addEventListener('wheel', wheel, { passive: false });
    canvas.addEventListener('focus', focusIn);
    const keyTargets = [canvas, mirror.root];
    for (const el of keyTargets) {
        el.addEventListener('keydown', key);
        el.addEventListener('contextmenu', contextMenu);
        el.addEventListener('focusout', focusOut);
    }
    return () => {
        canvas.removeEventListener('mousedown', keepFocus);
        canvas.removeEventListener('pointerdown', down);
        canvas.removeEventListener('pointermove', move);
        canvas.removeEventListener('pointerup', up);
        canvas.removeEventListener('pointercancel', cancel);
        canvas.removeEventListener('wheel', wheel);
        canvas.removeEventListener('focus', focusIn);
        for (const el of keyTargets) {
            el.removeEventListener('keydown', key);
            el.removeEventListener('contextmenu', contextMenu);
            el.removeEventListener('focusout', focusOut);
        }
        if (tabbable)
            canvas.removeAttribute('tabindex');
        host.remove();
        mirror.remove();
        if (ctx.textHost === host)
            ctx.textHost = null;
        if (ctx.accessHost === mirror)
            ctx.accessHost = null;
    };
}
