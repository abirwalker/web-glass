# web-glass

A TypeScript library for building Liquid Glass interfaces on the web with WebGPU.

It supports real-time refraction, blur, spring animations and interactive controls. No runtime dependencies.

See the [documentation](https://github.com/abirwalker/web-glass/wiki) for setup instructions, examples and the API reference.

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

The [npm package](https://www.npmjs.com/package/@abirwalker/web-glass) includes TypeScript declarations. Import the controls you need in a browser project with WebGPU support.

```ts
import { Button, Context, Renderer, Ui } from '@abirwalker/web-glass';
```

See [the demo source](https://github.com/abirwalker/web-glass/blob/main/demo/glass.ts) for a complete example of how to set up a canvas, handle input and draw each frame.

## Run the demo

To run the demo locally, use Node.js 22.18 or later and a browser with WebGPU enabled, such as Chrome or Edge.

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

## Contributing

See the [contributing guide](https://github.com/abirwalker/web-glass/blob/main/CONTRIBUTING.md) for how the widgets and renderer work and how to run the tests.

## Credits

web-glass is based on [rust-glass](https://github.com/MasterKPG/rust-glass) by **Mohammad Amara**.

The demo's photo is "Orange clouds over mountains" by Nitish Meena, from [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Orange_clouds_over_mountains_(Unsplash).jpg), CC0.

## License

MIT or Apache 2.0, at your option. See [LICENSE-MIT](https://github.com/abirwalker/web-glass/blob/main/LICENSE-MIT) and [LICENSE-APACHE](https://github.com/abirwalker/web-glass/blob/main/LICENSE-APACHE).
