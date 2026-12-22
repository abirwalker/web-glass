// Glass over a moving 2D canvas backdrop: three glass panels to drag, one of controls
// whose thumbs lift into lenses, one of text to type and one of virtual rows, a row of glass buttons with a menu and
// tooltips, a tab bar whose selection flows like a drop, a clear circle and two drops that fuse.
// The Photo backdrop is a picture the library draws itself, under the glass.
import { Alert, Button, ButtonGroup, Checkbox, Collapsing, Color, ColorPicker, Context, ContextMenu, Corner, DragValue, FloatingWindow, Glass, glassShape, ICONS, listen, Material, NavList, Panel as GlassPanel, Picture, Popup, RadioGroup, Rect, rect, createRenderer, runFrames, ScrollArea, Segmented, Select, Sheet, Slider, SplitButton, SpringRect, Stepper, Switch, TabBar, TextArea, TextField, Theme, Toast, Tuning, Ui, Vec2, vec2, } from '../src/index.js';
const canvas = document.querySelector('#glass');
const backdrop = document.createElement('canvas');
const paint = backdrop.getContext('2d');
function fail(message) {
    const box = document.querySelector('#error');
    box.textContent = message;
    box.style.display = 'grid';
}
let renderer;
try {
    const backend = new URLSearchParams(location.search).get('backend');
    renderer = await createRenderer(canvas, backend === 'webgl2' || backend === 'webgpu' ? backend : 'auto');
}
catch (error) {
    fail(`${error.message} The demo needs WebGPU or WebGL2.`);
    throw error;
}
if ('device' in renderer)
    renderer.device.addEventListener('uncapturederror', event => {
        const { error } = event;
        console.error(error.message);
        fail(`WebGPU error: ${error.message}`);
    });
let width = 0;
let height = 0;
let ppp = 1;
function resize() {
    ppp = devicePixelRatio;
    width = innerWidth;
    height = innerHeight;
    canvas.width = backdrop.width = Math.round(width * ppp);
    canvas.height = backdrop.height = Math.round(height * ppp);
}
addEventListener('resize', () => {
    resize();
    const layout = panelHomes();
    panels.forEach((panel, i) => {
        const home = layout[i];
        panel.target = panel.target === panel.home ? home : fitPanel(Rect.fromMinSize(panel.target.min, home.size()));
        panel.home = home;
    });
    loop.wake();
});
resize();
const theme = new Theme();
const ctx = new Context(theme);
ctx.glyphs = renderer.text;
listen(canvas, ctx);
const accent = new ColorPicker(theme.accent);
const tint = new Slider(theme.glassTint);
const SCENES = 6;
// "Orange clouds over mountains" by Nitish Meena, CC0, from Wikimedia Commons. Relative to the built script in dist/demo.
const photo = await Picture.load(new URL('../../demo/photo.jpg', import.meta.url).href).catch(() => null);
const scenes = new Slider(1, { min: 1, max: SCENES, step: 1, text: v => `${v} of ${SCENES}` });
theme.reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const animate = new Switch(!theme.reduceMotion);
const measureLabel = (label, size) => renderer.text.layout(label, { size, weight: 600 }).width;
const PANELS = [Material.THICK, Material.REGULAR, Material.CLEAR];
const SCENE_LIST = [
    { icon: 'Sun', label: 'Glow' },
    { icon: 'Layers', label: 'Stripes' },
    { icon: 'Pencil', label: 'Text' },
    { icon: 'Palette', label: 'Colors' },
    { icon: 'Moon', label: 'Night' },
    { icon: 'Photo', label: 'Photo' },
];
// One tab per backdrop, in step with the Backdrop slider, the Backdrop menu and the keys.
const sceneTabs = new TabBar(SCENE_LIST);
const panelKind = new Segmented(['Thick', 'Regular', 'Clear'], 0, measureLabel);
// Read from the materials themselves, so the table stays true when they are tuned.
const PANEL_GLASS = PANELS.map((m, i) => [
    panelKind.labels[i], `${Math.round(m.blur)} pt`, `${m.saturation.toFixed(2)}×`, `${m.refraction} pt`, `${m.depth} pt`,
]);
const glassTable = new ScrollArea({ axis: 'horizontal', contentWidth: 480, height: 144, fade: 12 });
const PANEL_CORNERS = [12, 20, 28, 36];
const panelCorners = new Select(['Sharp', 'Soft', 'Round', 'Extra round'], 2);
const cycle = new Checkbox('Cycle backdrops');
const interval = new DragValue(8, { min: 2, max: 60, speed: 0.1, decimals: 1, suffix: ' s' });
let nextBackdrop = 0;
const tabPlace = new RadioGroup(['Top', 'Bottom']);
const stepScene = new ButtonGroup([{ icon: 'ChevronLeft', label: 'Previous backdrop' }, { icon: 'ChevronRight', label: 'Next backdrop' }]);
// Shortcuts of the demo itself. Tab, Enter, Space and the arrows belong to the controls.
addEventListener('keydown', event => {
    if (event.key >= '1' && event.key <= String(SCENES)) {
        scenes.value = Number(event.key);
        nextBackdrop = 0;
    }
    if (event.key.toLowerCase() === 'm')
        animate.toggle();
    loop.wake();
});
// Backdrops with sharp edges, fine text and strong color, so the bend, blur and rim read clearly.
function drawBackdrop(t) {
    const p = paint;
    p.setTransform(ppp, 0, 0, ppp, 0, 0);
    const scene = scenes.value;
    if (scene === 1) {
        const g = p.createLinearGradient(0, 0, width, height);
        g.addColorStop(0, '#ff9a3c');
        g.addColorStop(0.5, '#ff3d77');
        g.addColorStop(1, '#3a7bff');
        p.fillStyle = g;
        p.fillRect(0, 0, width, height);
        for (let i = 0; i < 7; i++) {
            const x = width * (0.5 + 0.42 * Math.sin(t * 0.3 + i * 1.7));
            const y = height * (0.5 + 0.38 * Math.cos(t * 0.23 + i * 2.3));
            p.fillStyle = ['#ffe14d', '#29d3c2', '#ffffff', '#7a3cff', '#ff7a1a', '#00b3ff', '#ff4fd8'][i];
            p.beginPath();
            p.arc(x, y, 60 + 30 * Math.sin(t + i), 0, Math.PI * 2);
            p.fill();
        }
    }
    else if (scene === 2) {
        p.fillStyle = '#fafafa';
        p.fillRect(0, 0, width, height);
        const shift = (t * 40) % 48;
        for (let x = -48; x < width + 48; x += 48) {
            p.fillStyle = '#111';
            p.fillRect(x + shift, 0, 18, height);
        }
    }
    else if (scene === 5) {
        // Night: dark enough that small glass turns dark, with bright lights drifting under the
        // buttons so they turn light again as one passes.
        const g = p.createLinearGradient(0, 0, 0, height);
        g.addColorStop(0, '#0b1026');
        g.addColorStop(1, '#1a0b2e');
        p.fillStyle = g;
        p.fillRect(0, 0, width, height);
        for (let i = 0; i < 5; i++) {
            const x = ((t * 45 + i * width / 5) % (width + 240)) - 120;
            const y = height - 70 + Math.sin(t * 0.7 + i * 1.9) * 30;
            p.fillStyle = ['#ffd84d', '#9fe8ff', '#ffffff', '#ff9ec7', '#c6ff8f'][i];
            p.beginPath();
            p.arc(x, y, 46, 0, Math.PI * 2);
            p.fill();
        }
    }
    else if (scene === 6) {
        // Under the photo, which the frame draws, and all that shows if it did not load.
        p.fillStyle = '#3a2418';
        p.fillRect(0, 0, width, height);
    }
    else if (scene === 3) {
        p.fillStyle = '#f4efe6';
        p.fillRect(0, 0, width, height);
        p.fillStyle = '#1b1b1b';
        p.font = '600 22px Georgia, serif';
        const lines = ['The surface is flat in the middle and curves down near its outline.',
            'Light passing through the curved part bends towards the middle,',
            'so the edge shows the backdrop from further inside.'];
        const offset = (t * 30) % 40;
        for (let y = -40, i = 0; y < height + 40; y += 40, i++)
            p.fillText(lines[i % lines.length], 24, y + offset);
    }
    else {
        const cells = 9;
        const size = Math.max(width, height) / cells;
        for (let i = 0; i < cells; i++) {
            for (let j = 0; j < cells; j++) {
                p.fillStyle = `hsl(${(i * 40 + j * 13 + t * 20) % 360} 80% ${45 + 15 * Math.sin(t + i + j)}%)`;
                p.fillRect(i * size, j * size, size, size);
            }
        }
    }
}
// A panel follows a drag on a spring, so it moves like rust-glass's windows. Each is a layer of
// its own: a press brings it to the front, where it refracts the one behind.
const PANEL_CORNER = 28;
function makePanel(name, title, home, content, scrollOptions = {}) {
    const scroll = new ScrollArea({ fade: 18, padding: { x: 24, y: 20 }, corner: PANEL_CORNER, ...scrollOptions });
    const menu = new ContextMenu({ width: 220, label: `${title} panel actions` });
    const glass = new GlassPanel(home, { padding: 0, order: 'window' });
    return { name, glass, home, spring: new SpringRect(home), target: home, grab: Vec2.ZERO, scroll, menu, content };
}
// One of each kind over the backdrop, each with a real action.
// Its label names the backdrop; the width fits the longest, so the row does not shift.
const sceneMenu = new Button('Glow', { icon: 'Photo', minWidth: 122 });
const scenePopup = new Popup(220);
const pause = new Button('Pause', { kind: 'prominent', icon: 'Pause' });
const reset = new Button('Reset panels', { kind: 'clear', icon: 'Window' });
const openSheet = new Button('Sheet', { kind: 'clear', icon: 'Layers' });
const openShortcuts = new Button('Shortcuts', { kind: 'clear', icon: 'Info' });
const accents = new SplitButton('Plus', [
    { icon: 'Drop', label: 'Pink accent', tint: Color.PINK },
    { icon: 'Drop', label: 'Blue accent', tint: Color.BLUE },
    { icon: 'Drop', label: 'Green accent', tint: Color.GREEN },
]);
const shortcuts = new FloatingWindow('Shortcuts', { at: vec2(innerWidth / 2 - 140, 120), open: false, closable: true });
const demoSheet = new Sheet({ title: 'Sheet options', width: 380 });
const sheetPlacement = new Segmented(['Center', 'Bottom'], 0, measureLabel);
const confirmResetBtn = new Button('Reset all panels', { kind: 'tinted', tint: Color.RED, icon: 'Trash' });
const closeSheetBtn = new Button('Done', { kind: 'prominent' });
const resetAlert = new Alert({
    title: 'Reset all panels?',
    message: 'All three panels will glide back to their starting positions.',
    icon: 'Window',
    actions: [{ label: 'Cancel', kind: 'cancel' }, { label: 'Reset', kind: 'destructive' }],
});
const toasts = new Toast({ placement: 'top', duration: 3.5 });
let undoTargets = null;
let undoToastId = null;
function resetPanels() {
    // Keep the first pre-reset snapshot if Reset is clicked again while Undo is still pending.
    if (undoToastId === null || !toasts.has(undoToastId))
        undoTargets = panels.map(p => p.target);
    else
        toasts.dismiss(undoToastId);
    for (const panel of panels)
        panel.target = panel.home;
    undoToastId = toasts.show('Panels reset', { icon: 'Check', iconColor: Color.GREEN, action: 'Undo' });
}
// A name on the left and its value on the right, over a control.
function heading(ui, name, value) {
    ui.horizontal(row => {
        row.strong(name);
        if (value === undefined)
            return;
        const w = renderer.text.layout(value, { size: theme.bodySize }).width;
        row.space(row.availableWidth() - w - row.spacing);
        row.secondary(value);
    });
}
const iconNames = Object.keys(ICONS).map(icon => [icon, icon.replace(/(?<=[a-z])(?=[A-Z0-9])/g, ' ')]);
const noteLines = new Stepper(6, { min: 3, max: 12, text: n => `Up to ${n} lines` });
const note = new TextArea('', { placeholder: 'Write a note. Long lines wrap as you type.', maxLines: 6 });
const iconSearch = new TextField('', { icon: 'Search', placeholder: `Search ${iconNames.length} icons`, clearButton: true });
const moreOptions = new Collapsing('More options');
function cycleDetails(ui) {
    ui.spacing = 2;
    ui.settingsRow('Interval', control => {
        if (control.dragValue(interval))
            nextBackdrop = ctx.now() + interval.value;
        control.tooltip('Drag or use arrow keys to adjust seconds');
    });
    ui.horizontal(status => {
        status.spacing = 6;
        if (animate.on)
            status.name('Backdrop animation').spinner({ size: 18 });
        status.label(animate.on ? 'Backdrop moving' : 'Motion paused');
    });
}
function panelContent(ui) {
    heading(ui, 'Glass tint', `${Math.round(tint.value * 100)}%`);
    ui.name('Glass tint').slider(tint);
    ui.space(8);
    ui.section('Appearance', section => {
        if (section.settingsRow('Accent', row => row.colorPicker(accent), { icon: 'Palette', color: Color.PURPLE })) {
            theme.accent = accent.color;
        }
        section.settingsRow('Animate backdrop', row => row.switch(animate), { icon: 'Play', color: Color.GREEN });
    });
    ui.space(8);
    heading(ui, 'Backdrop', `${scenes.value} of ${SCENES}`);
    ui.name('Backdrop').slider(scenes);
    ui.space(8);
    ui.strong('Panel');
    ui.name('Panel').segmented(panelKind);
    ui.space(8);
    ui.collapsing(moreOptions, more => {
        more.strong('Corners');
        if (more.name('Corners').select(panelCorners)) {
            const r = PANEL_CORNERS[panelCorners.selected];
            for (const panel of panels)
                panel.scroll.corner = r;
        }
        more.space(8);
        if (more.checkbox(cycle))
            nextBackdrop = ctx.now() + interval.value;
        more.horizontal(row => {
            const left = cycle.on ? Math.max(0, nextBackdrop - ctx.now()) : 0;
            const label = cycle.on ? `${Math.ceil(left)} s` : 'Off';
            row.name('Time remaining until next backdrop').gauge(left / interval.value, label, { tint: theme.accent });
            row.vertical(row.availableWidth() - row.spacing, cycleDetails);
        });
        if (showTabs()) {
            more.space(8);
            more.strong('Tab bar');
            more.name('Tab bar').radios(tabPlace);
        }
        more.space(8);
        heading(more, 'Panel glass', 'Shift + wheel');
        more.scroll(glassTable, table => {
            table.name('Panel glass').table(['Glass', 'Blur', 'Saturation', 'Refraction', 'Depth'], PANEL_GLASS);
        });
    });
    ui.space(8);
    if (ui.link('Abir Walker on GitHub'))
        open('https://github.com/abirwalker', '_blank', 'noopener');
    if (ui.link('rust-glass on GitHub'))
        open('https://github.com/MasterKPG/rust-glass', '_blank', 'noopener');
}
const notesView = { icon: 'Pencil', label: 'Notes' };
const iconsView = { icon: 'Grid', label: 'Icons' };
const library = new NavList([notesView, iconsView, { icon: 'Photo', label: 'Photo' }]);
library.reorderable = true;
function textContent(ui) {
    ui.name('Library').navList(library);
    ui.space(8);
    const view = library.items[library.selected];
    if (view === notesView) {
        ui.name('Note height').stepper(noteLines);
        note.maxLines = noteLines.value;
        ui.textArea(note);
    }
    else if (view === iconsView) {
        iconContent(ui);
    }
    else {
        photoContent(ui);
    }
}
function photoContent(ui) {
    ui.horizontal(row => {
        if (photo)
            row.image(photo, vec2(52, 52), { corner: Corner.radius(12), description: 'Orange clouds over mountains at sunset' });
        row.vertical(row.availableWidth(), col => {
            col.strong('Photo backdrop');
            col.secondary(photo ? 'Nitish Meena, CC0' : 'demo/photo.jpg did not load');
        });
    }, 'center');
}
function iconContent(ui) {
    ui.textField(iconSearch);
    const query = iconSearch.text.trim().toLowerCase();
    const found = iconNames.filter(([, name]) => name.toLowerCase().includes(query));
    heading(ui, 'Icons', `${found.length}`);
    if (!found.length)
        ui.secondary(`No icon is called "${iconSearch.text.trim()}"`);
    for (const [icon, name] of found) {
        ui.horizontal(row => {
            row.icon(icon, 20);
            row.space(4);
            row.label(name);
        });
    }
}
function fitPanel(box) {
    const x = Math.max(0, Math.min(box.min.x, width - box.width()));
    const y = Math.max(0, Math.min(box.min.y, height - box.height()));
    return Rect.fromMinSize(vec2(x, y), box.size());
}
function showTabs() {
    return width >= sceneTabs.size().x + 16 && height >= 560;
}
function toolbarY() {
    return height - (width < 760 ? 36 : 84) - (width < 1000 ? 58 : 0);
}
function panelHomes() {
    if (width >= 1080 && height >= 570) {
        return [rect(80, 90, 340, 302), rect(456, 120, 300, 302), rect(792, 150, 260, 302)];
    }
    const top = showTabs() ? 90 : 12;
    const room = toolbarY() - 30 - top;
    if (width >= 690) {
        const x = (width - 660) / 2;
        const h = Math.max(95, Math.min(302, Math.floor((room - 12) * .6)));
        const rows = Math.max(80, Math.min(190, room - h - 12));
        return [rect(x, top, 340, h), rect(x + 360, top, 300, h), rect(x, top + h + 12, 340, rows)];
    }
    const w = Math.min(width - 20, 340);
    const x = (width - w) / 2;
    const h = Math.max(84, Math.min(302, Math.floor((room - 20) * .38)));
    const rows = Math.max(62, Math.min(190, room - 20 - 2 * h));
    return [rect(x, top, w, h), rect(x, top + h + 10, w, h), rect(x, top + 2 * h + 20, w, rows)];
}
const [controlsHome, textHome, rowsHome] = panelHomes();
const rowsPanel = makePanel('rows', 'Virtual rows', rowsHome, (ui, scroll) => {
    const rowHeight = 28;
    ui.scrollRows(scroll, rowHeight, 100_000, (row, i) => {
        row.strong(`Row ${(i + 1).toLocaleString('en-US')} of 100,000`);
        // A fixed second column avoids caching a horizontal layout for every row visited.
        const column = new Rect(row.maxRect.min.add(vec2(186, 0)), row.maxRect.max);
        const offset = new Ui(ctx, column, `${row.id}/offset`, row.surface);
        offset.secondary(`Offset ${(i * (rowHeight + row.spacing)).toLocaleString('en-US')} pt`);
    });
}, { axis: 'both', contentWidth: 338 });
const panels = [
    makePanel('controls', 'Controls', controlsHome, (ui, scroll) => ui.scroll(scroll, panelContent)),
    makePanel('text', 'Notes and icons', textHome, (ui, scroll) => ui.scroll(scroll, textContent)),
    rowsPanel,
];
// A panel lies over the content and refracts everything it is dragged over. It is registered
// before its controls, so they take the pointer and it drags from any spot between them.
function drawPanel(ui, panel, dt) {
    if (panel.spring.step(panel.target, Tuning.SMOOTH, Tuning.SMOOTH, dt))
        ctx.requestRepaint();
    panel.glass.rect = panel.spring.rect();
    panel.glass.corner = PANEL_CORNERS[panelCorners.selected];
    panel.glass.material = PANELS[panelKind.selected];
    ui.panel(panel.glass, panelUi => {
        const layer = ctx.paint.layer;
        const drag = panelUi.interact(panel.name, panelUi.maxRect, 'drag');
        // From where the press began, which the pointer may have left within the same frame.
        if (drag.pressed)
            panel.grab = ctx.pressOrigin().sub(panel.target.min);
        if (drag.held && drag.pointer)
            panel.target = Rect.fromMinSize(drag.pointer.sub(panel.grab), panel.target.size());
        panel.content(panelUi, panel.scroll);
        panelUi.contextMenu(panel.menu, drag, menu => {
            if (menu.menuItem('Bring to front', { icon: 'Layers' }))
                ctx.raiseLayer(layer);
            if (menu.menuItem('Reset this panel', { icon: 'Window' })) {
                panel.target = panel.home;
                panel.scroll.jump(0, ctx.now());
                if (panel === rowsPanel)
                    panel.scroll.x.jump(0, ctx.now());
                if (panel.name === 'controls')
                    glassTable.x.jump(0, ctx.now());
            }
            if (menu.menuItem(animate.on ? 'Pause backdrop' : 'Play backdrop', { icon: animate.on ? 'Pause' : 'Play', shortcut: 'M' })) {
                animate.toggle();
            }
            menu.separator();
            if (menu.menuItem('Reset all panels', { icon: 'Trash', destructive: true }))
                resetPanels();
        });
    });
}
const passInfo = document.querySelector('#passes');
let shownPasses = -1;
let clock = 0;
function frame(now) {
    theme.glassTint = tint.value;
    ctx.begin(vec2(width, height), ppp, now / 1000);
    // The moving backdrop and the wait for the next one change with time, not with input.
    if (animate.on || cycle.on)
        ctx.requestRepaint();
    const dt = ctx.dt;
    if (animate.on)
        clock += dt;
    // Use the frame timestamp for the countdown: animation dt is capped on slow frames.
    if (cycle.on) {
        if (!nextBackdrop)
            nextBackdrop = ctx.now() + interval.value;
        if (ctx.now() >= nextBackdrop) {
            scenes.value = scenes.value % SCENES + 1;
            nextBackdrop = ctx.now() + interval.value;
        }
    }
    const sceneBefore = scenes.value;
    drawBackdrop(clock);
    const paint = ctx.paint;
    const ui = new Ui(ctx, ctx.screen, 'demo');
    if (scenes.value === 6 && photo) {
        // A little larger than the window, drifting slowly, so the glass has something moving to bend.
        const drift = vec2(Math.sin(clock * 0.15) * width * 0.02, Math.cos(clock * 0.11) * height * 0.02);
        const box = Rect.fromCenterSize(vec2(width / 2, height / 2).add(drift), vec2(width * 1.06, height * 1.06));
        ctx.withLayer(ctx.layer('photo', 'background'), () => paint.image(box, Corner.radius(0), photo, 'cover'));
    }
    if (!sceneTabs.isHeld())
        sceneTabs.selected = scenes.value - 1;
    const stacked = width < 1000;
    const compact = width < 750;
    const barY = toolbarY();
    const tabY = tabPlace.selected === 0 ? 52 : barY - 66;
    if (showTabs())
        ui.region('backdrops', rect(0, tabY - 52, width, 104), tabs => {
            if (tabs.tabBar(sceneTabs, tabs.maxRect.center()))
                scenes.value = sceneTabs.selected + 1;
        });
    const motionLabel = animate.on ? 'Pause' : 'Play';
    pause.icon = motionLabel;
    pause.label = width < 500 ? '' : motionLabel;
    reset.label = compact ? '' : 'Reset panels';
    openSheet.label = compact ? '' : 'Sheet';
    openShortcuts.label = compact ? '' : 'Shortcuts';
    // Center the closed toolbar while leaving room for three actions to its right.
    const inset = stacked ? 0 : Math.min(3 * 64, width - 1000);
    const row = new Ui(ctx, rect(inset, barY - 26, width - inset, 52), 'buttons');
    row.spacing = width < 500 ? 6 : 12;
    row.horizontal(r => {
        const sceneLabel = SCENE_LIST[scenes.value - 1].label;
        sceneMenu.label = width < 410 ? '' : sceneLabel;
        r.name(sceneLabel).menuButton(sceneMenu, scenePopup, menu => {
            SCENE_LIST.forEach(({ icon, label }, i) => {
                if (menu.menuItem(label, { icon, shortcut: String(i + 1), checked: scenes.value === i + 1 })) {
                    scenes.value = i + 1;
                    // Reselecting the current backdrop also starts a full interval.
                    nextBackdrop = ctx.now() + interval.value;
                    scenePopup.open = false;
                }
            });
        });
        const step = r.buttonGroup(stepScene);
        if (step !== null)
            scenes.value = (scenes.value + (step === 0 ? SCENES - 2 : 0)) % SCENES + 1;
        if (r.name(motionLabel).button(pause))
            animate.toggle();
        r.tooltip(`${animate.on ? 'Pause' : 'Play'} the backdrop (M)`);
        if (r.name('Reset panels').button(reset))
            resetPanels();
        r.tooltip('Move the panels back to where they started');
        if (r.name('Sheet').button(openSheet))
            demoSheet.open = true;
        r.tooltip('Open the modal sheet and alert demo');
        if (r.name('Shortcuts').button(openShortcuts))
            shortcuts.open = !shortcuts.open;
        r.tooltip('Show the keyboard shortcuts in a window you can drag');
        if (!stacked)
            showAccents(r);
    }, 'center');
    if (stacked)
        showAccents(new Ui(ctx, rect((width - 244) / 2, barY + 32, 244, 52), 'accents'));
    ui.window(shortcuts, win => {
        win.secondary('1 to 6: choose a backdrop');
        win.secondary('Drag a grip to reorder the library.');
        win.secondary('On a grip: Shift + ↑ or ↓ to move.');
        win.secondary('Esc: cancel a drag');
        win.secondary('M: pause or play the backdrop');
        win.secondary('Shift + wheel: scroll sideways');
        win.secondary('Double click this bar to fold the window.');
    });
    paint.addGlass(Glass.of(Rect.fromCenterSize(vec2(width - 90, 90), vec2(72, 72)), Corner.CAPSULE, Material.CLEAR));
    // Two drops of one element fuse where they come close.
    const drops = vec2(width - 160, height / 2);
    const orbit = drops.add(vec2(Math.cos(clock * 0.9) * 90, Math.sin(clock * 0.9) * 40));
    paint.addGlass(Glass.group([
        glassShape(Rect.fromCenterSize(drops, vec2(84, 84)), Corner.CAPSULE),
        glassShape(Rect.fromCenterSize(orbit, vec2(60, 60)), Corner.CAPSULE),
    ], Material.REGULAR).withFuse(28));
    for (const panel of panels)
        drawPanel(ui, panel, dt);
    ui.sheet(demoSheet, s => {
        s.strong('Placement');
        if (s.name('Placement').segmented(sheetPlacement))
            demoSheet.placement = sheetPlacement.selected === 0 ? 'center' : 'bottom';
        s.space(8);
        s.secondary('Press Escape or click outside to close.');
        s.secondary('Tab stays inside while open.');
        s.space(12);
        s.horizontal(actions => {
            if (actions.button(confirmResetBtn))
                resetAlert.open = true;
            if (actions.button(closeSheetBtn))
                demoSheet.open = false;
        });
    });
    if (ui.alert(resetAlert) === 1) {
        resetPanels();
        demoSheet.open = false;
    }
    // Keep the top toast clear of the tab bar when the bar sits at the top.
    toasts.inset = tabPlace.selected === 0 ? 96 : 18;
    const acted = ui.toast(toasts);
    if (acted !== null && acted === undoToastId && undoTargets) {
        panels.forEach((panel, i) => {
            if (undoTargets?.[i])
                panel.target = fitPanel(Rect.fromMinSize(undoTargets[i].min, panel.home.size()));
        });
        undoTargets = null;
        undoToastId = null;
    }
    ctx.end();
    // A backdrop picked by hand starts the wait again.
    if (scenes.value !== sceneBefore)
        nextBackdrop = ctx.now() + interval.value;
    renderer.render(backdrop, paint, { ppp });
    const passes = renderer.passes();
    if (passes !== shownPasses) {
        shownPasses = passes;
        passInfo.textContent = `Glass drawn in ${passes} ${passes === 1 ? 'pass' : 'passes'}`;
    }
}
function showAccents(ui) {
    const choice = ui.name('Accent presets').splitButton(accents);
    if (choice !== null) {
        accent.color = accents.items[choice].tint;
        theme.accent = accent.color;
    }
}
const loop = runFrames(ctx, renderer, frame);
