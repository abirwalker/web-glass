# web-glass

Liquid Glass UI for the web, rendered in real time on WebGPU.

Panels, buttons, sliders, switches and tab bars made of glass that refracts the page behind it, swells under your finger, and turns light or dark as the backdrop changes. You write the UI as plain code that runs every frame, and each widget keeps its own state.

Work in progress. It builds as an npm package, but it isn't published yet.

## What works

- Three glass materials, regular, clear and thick, and glass that refracts other glass
- Shapes, text, icons and masks drawn on the GPU between the glass
- Button, slider, switch, segmented control, tab bar, and a scroll area that glides and rubber-bands like iOS
- Checkbox, radio buttons, button group, progress bar, gauge, spinner and link
- A select dropdown, a stepper, and a color picker
- A text field, and a text area that wraps its lines and grows. Both type through the browser, so the IME, copy and paste and undo work as usual
- Pictures, drawn under the glass or inside it
- Menus that grow out of their button, popups and tooltips
- Modal sheets, alerts and toasts
- Layers, so windows, popups and sheets stack and take input in the right order
- Keyboard use with Tab, Enter, Space, Escape and the arrow keys. Tab moves into the canvas and back out to the page
- Screen readers: each control is mirrored as an invisible HTML element over the canvas
- Frames are drawn only while something changes, so a still page uses no GPU time

## Try the demo

Needs Node 22.18 or later, which runs TypeScript directly, and a browser with WebGPU (Chrome or Edge).

```sh
npm install
npm run demo
```

Then open http://127.0.0.1:5180/.

## WebGPU screenshot tests

After installing dependencies, install Chromium's headless shell and run the tests:

```sh
npx playwright install chromium --only-shell
npm run test:visual
```

Playwright starts a local server on port 5197 (override with `VISUAL_TEST_PORT`).
Chromium uses SwiftShader to render three glass materials and a switch at frames
0, 4 and 60 of a 60 Hz animation. A separate scene checks gauges and an
indeterminate spinner. CI runs on Windows.

Inspect failures in `test-results/visual/` or the `webgpu-diffs` CI artifact.
For an intentional rendering change, run `npm run test:visual -- --update-snapshots=changed`
and review the PNG changes in `visual/baselines/` before committing.

## Credits

web-glass is based on [rust-glass](https://github.com/MasterKPG/rust-glass) by **Mohammad Amara**.

The demo's photo is "Orange clouds over mountains" by Nitish Meena, from [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Orange_clouds_over_mountains_(Unsplash).jpg), CC0.

## License

MIT or Apache 2.0, at your option, the same as rust-glass. See [LICENSE-MIT](LICENSE-MIT) and [LICENSE-APACHE](LICENSE-APACHE).
