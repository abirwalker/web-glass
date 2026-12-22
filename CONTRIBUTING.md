# Contributing to web-glass

Follow the [demo setup](README.md#run-the-demo) to install the dependencies and run the project locally.

Open [the playground](http://127.0.0.1:5180/index.html) to switch between demos. `npm run build:site` prepares a static copy in `dist/playground/`. GitHub Pages serves the contents of that directory from the `gh-pages` branch. Publishing a new build is a separate step from merging a change to `main`.

## How it works

The [demo](demo/glass.ts) creates each widget once and reuses it across frames. For example, a [switch](src/widgets/switch.ts) remembers whether it’s on and where its thumb is as it moves.

Each frame starts with `Context.begin()` and ends with `Context.end()`. The [context](src/ui/context.ts) uses the previous frame’s layout to work out which control received a click. [Ui](src/ui/ui.ts) lays out the controls and records what to draw.

The [WebGPU renderer](src/gpu/renderer.ts) draws the backdrop first. Before drawing glass, it takes what’s already on screen and makes blurred copies at smaller sizes. That’s why a glass panel can refract another panel underneath it.

## Local checks

Run the type checker and unit tests from the repository root.

```sh
npm run check
npm test
```

## Visual regression tests

Playwright compares screenshots against [reference images](visual/baselines) to catch rendering changes. The suite covers the three glass materials, gauges, a spinner and three frames of a switch animation.

After `npm install`, install Chromium’s headless shell once.

```sh
npx playwright install chromium --only-shell
```

Run the suite after changing a widget or the renderer.

```sh
npm run test:visual
```

**If a test fails**, compare the images in `test-results/visual/` or download the `webgpu-diffs` artifact from the Windows CI run.

**If the change is intentional**, run `npm run test:visual -- --update-snapshots=changed` and review the updated PNGs before committing.

<details>
<summary>Rendering and server settings</summary>

Chromium renders the scenes with SwiftShader. The switch test captures frames 0, 4 and 60 at a simulated 60 Hz. Playwright starts a local server on port `5197`. Set `VISUAL_TEST_PORT` to use another port.

</details>
