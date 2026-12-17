# web-glass

Liquid Glass UI for the web, rendered in real time on WebGPU.

Panels, buttons, sliders, switches and tab bars made of glass that refracts the page behind it, swells under your finger, and turns light or dark as the backdrop changes. You write the UI as plain code that runs every frame, and each widget keeps its own state.

Work in progress, not on npm yet.

## What works

- Three glass materials, regular, clear and thick, and glass that refracts other glass
- Shapes, text, icons and masks drawn on the GPU between the glass
- Button, slider, switch, segmented control, tab bar, and a scroll area that glides and rubber-bands like iOS
- Checkbox, radio buttons, button group, progress bar and link
- A text field that types through the browser, so the IME, copy and paste and undo work as usual
- Menus that grow out of their button, popups and tooltips
- Layers, so windows and popups stack and take input in the right order
- Keyboard use with Tab, Enter, Space, Escape and the arrow keys

## Try the demo

Needs Node 22.18 or later, which runs TypeScript directly, and a browser with WebGPU (Chrome or Edge).

```sh
npm install
npm run demo
```

Then open http://127.0.0.1:5180/.

## Credits

web-glass is based on [rust-glass](https://github.com/MasterKPG/rust-glass) by **Mohammad Amara**.

## License

MIT or Apache 2.0, at your option, the same as rust-glass. See [LICENSE-MIT](LICENSE-MIT) and [LICENSE-APACHE](LICENSE-APACHE).
