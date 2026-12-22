/**
 * Text for the shape shader. rust-glass lays out and rasterizes glyphs itself; here the browser
 * does both, a label at a time, through the 2D canvas. These types are shared by the paint list,
 * which runs anywhere, and the atlas, which needs a browser.
 */
/** The CSS font of `style` at `size` pixels. */
export function cssFont(style, size) {
    return `${style.weight ?? 400} ${size}px ${style.family ?? 'system-ui, sans-serif'}`;
}
