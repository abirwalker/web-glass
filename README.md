# web-glass

A TypeScript library for building Liquid Glass interfaces on the web with WebGPU.

It supports real-time refraction, blur, spring animations and interactive controls. No runtime dependencies.

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/components-dark.webp">
    <img src="docs/widgets-animated.webp" width="780" alt="Dark glass controls including a slider, switches, a stepper, color swatches and circular gauges">
  </picture>
</p>

## Run the demo

The npm package is still in development. To run the demo locally, use Node.js 22.18 or later and a browser with WebGPU enabled, such as Chrome or Edge.

From the repository root, install the dependencies and start the demo server.

```sh
npm install
npm run demo
```

Open [the demo](http://127.0.0.1:5180/) and select **Stripes**. Grab an empty part of a panel and drag it across the stripes. The lines bend at the edges and blur toward the center.

- **Compare materials.** Below the **Glass tint** slider, scroll to **Panel** and switch between **Thick**, **Regular** and **Clear**.
- **Scroll through 100,000 rows.** The list draws only the rows in view and a few just outside it.
- **Try the keyboard.** Press **Tab** to focus a slider, then use the arrow keys to adjust it.

## Contributing

See the [contributing guide](CONTRIBUTING.md) for how the widgets and renderer work and how to run the tests.

## Credits

web-glass is based on [rust-glass](https://github.com/MasterKPG/rust-glass) by **Mohammad Amara**.

The demo's photo is "Orange clouds over mountains" by Nitish Meena, from [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Orange_clouds_over_mountains_(Unsplash).jpg), CC0.

## License

MIT or Apache 2.0, at your option, the same as rust-glass. See [LICENSE-MIT](LICENSE-MIT) and [LICENSE-APACHE](LICENSE-APACHE).
