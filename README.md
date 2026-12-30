# web-glass

A TypeScript library for building Liquid Glass interfaces on the web with WebGPU and WebGL2.

It supports real-time refraction, blur, spring animations and interactive controls. No runtime dependencies.

[Try the playground](https://abirwalker.github.io/web-glass/) in your browser or see the [documentation](https://github.com/abirwalker/web-glass/wiki) for setup instructions, examples and the API reference.

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="https://raw.githubusercontent.com/abirwalker/web-glass/main/docs/components-dark.webp">
    <img src="https://raw.githubusercontent.com/abirwalker/web-glass/main/docs/widgets-animated.webp" width="780" alt="Dark glass controls including a slider, switches, a stepper, color swatches and circular gauges">
  </picture>
</p>

## Install

```sh
npm install @abirwalker/web-glass
```

The [npm package](https://www.npmjs.com/package/@abirwalker/web-glass) includes TypeScript declarations. For a canvas interface, `createRenderer` tries WebGPU first and falls back to WebGL2.

```ts
import { createRenderer } from '@abirwalker/web-glass';

const canvas = document.querySelector('canvas')!;
const renderer = await createRenderer(canvas);
```

See [the demo source](https://github.com/abirwalker/web-glass/blob/main/demo/glass.ts) for a complete example of how to set up a canvas, handle input and draw each frame.

## HTML controls

To add glass to an existing HTML button, use the DOM entry point. The browser still handles layout, focus and clicks.

```ts
import { attachGlass } from '@abirwalker/web-glass/dom';

const button = document.querySelector('button')!;
const detach = attachGlass(button, { material: 'regular', interactive: true });
```

Call `detach()` when removing the button. This shortcut uses SVG or CSS backdrop filters. To refract a canvas, image or video with WebGPU or WebGL2, pass it to [createGlassLayer](https://github.com/abirwalker/web-glass/wiki/DOM-controls).

### Standalone SVG lenses

Use `Lenses` when your app already handles layout, colors and interaction. It adds SVG filters to the document without styling your controls or installing observers.

```ts
import { Corner, Material } from '@abirwalker/web-glass';
import { Lenses } from '@abirwalker/web-glass/dom';

const lenses = new Lenses();
function update(controls: HTMLElement[]) {
  for (const el of controls) {
    const url = lenses.lens(el.offsetWidth, el.offsetHeight, Corner.CAPSULE, Material.LENS);
    el.style.backdropFilter = `blur(12px) ${url}`;
  }
  lenses.sweep();
}
```

Pass dimensions in CSS pixels. Use `Corner.radius(12)` or `12` for continuous corners, and `Corner.circular(12)` for circular corners. An empty string leaves the blur alone for collapsed surfaces, dimensions over 4096 pixels, maps over 1,048,576 pixels or an unavailable 2D context. Use plain blur in browsers without SVG backdrop filter support.

Each `Lenses` instance shares matching filters. Call `update` with **all** active controls on each layout change: `sweep()` removes filters unused since the last pass. For a single control you can give it its own instance. Call `lenses.dispose()` when removing the controls.

### DOM components and theme tokens

`@abirwalker/web-glass/dom` also exports reusable glass overlays and CSS custom-property themes:

- **`Toast`**: Spring-animated glass status pill (`placement`, `duration`, `blurOnly`) using `Lenses` and built-in icons (`Check`, `Info`, `Warning`).
- **`Alert`**: Native `<dialog>` modal confirmation/notice with `Lenses`, spring open/close, safe `Cancel` default focus, and soft tinted `destructive` buttons.
- **`darkGlassTheme`, `darkGlassStyleThemes`, `GLASS_STYLE_TINT`**: Scoped dark glass CSS custom properties (`--wg-panel`, `--wg-control`, `--wg-danger`, etc.) with `clear`, `regular`, and `frosted` style presets.

## Run the demo

Open the [canvas demo](https://abirwalker.github.io/web-glass/#canvas), try [HTML controls](https://abirwalker.github.io/web-glass/#html) or [compare buttons](https://abirwalker.github.io/web-glass/#buttons) side by side.

To run the demo locally, use Node.js 22.18 or later and a browser with WebGPU or WebGL2.

Clone the repository, install the dependencies and start the demo server.

```sh
git clone https://github.com/abirwalker/web-glass.git
cd web-glass
npm install
npm run demo
```

Open [the demo](http://127.0.0.1:5180/) and select **Stripes**. Grab an empty part of a panel and drag it across the stripes. The lines bend at the edges and blur toward the center.

- **Compare materials.** Below the **Glass tint** slider, scroll to **Panel** and switch between **Thick**, **Regular** and **Clear**.
- **Scroll through 100,000 rows.** The list draws only the rows in view and a few just outside it.
- **Try the keyboard.** Press **Tab** to focus a slider, then use the arrow keys to adjust it.

Open the [DOM demo](http://127.0.0.1:5180/demo/dom.html) to switch renderers or [compare buttons](http://127.0.0.1:5180/demo/buttons.html) to see the same controls drawn on a canvas and styled in HTML.

## Contributing

See the [contributing guide](https://github.com/abirwalker/web-glass/blob/main/CONTRIBUTING.md) for how the widgets and renderer work and how to run the tests.

## Credits

web-glass is based on [rust-glass](https://github.com/MasterKPG/rust-glass) by **Mohammad Amara**.

The demo's photo is "Orange clouds over mountains" by Nitish Meena, from [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Orange_clouds_over_mountains_(Unsplash).jpg), CC0.

## License

MIT or Apache 2.0, at your option. See [LICENSE-MIT](https://github.com/abirwalker/web-glass/blob/main/LICENSE-MIT) and [LICENSE-APACHE](https://github.com/abirwalker/web-glass/blob/main/LICENSE-APACHE).
