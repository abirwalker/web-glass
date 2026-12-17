/**
 * A text field for several lines, which wraps its text to its width and grows with it up to
 * {@link TextArea.maxLines}, then scrolls. Typing comes from the context's text host, as for
 * {@link TextField}. {@link Ui.textArea} adds it.
 */
import { EditableText, graphemeStops } from './text-field.ts';
import { ScrollArea } from './scroll.ts';

export interface TextAreaOptions {
  /** Shown while it is empty. */
  placeholder?: string;
  /** How many lines tall it is while the text is shorter. The default is 3. */
  lines?: number;
  /** How many lines it grows to before it scrolls. The default is 8. */
  maxLines?: number;
  /** Width in points. By default it takes the available width, from 120 to 560. */
  width?: number;
}

/** A line as drawn: the text from `start` to `end`, which leaves out the line break after it. */
export interface Line {
  readonly start: number;
  readonly end: number;
}

export class TextArea extends EditableText {
  lines: number;
  maxLines: number;
  /** @internal Scrolls the lines past {@link TextArea.maxLines}. */
  readonly scroller = new ScrollArea();
  /** @internal Where the caret moving up and down keeps to, from the left of the lines. */
  goal: number | null = null;
  private wrapped: { text: string; width: number; lines: Line[] } | null = null;

  constructor(text = '', options: TextAreaOptions = {}) {
    super(text, options.placeholder ?? '', options.width ?? null);
    this.lines = options.lines ?? 3;
    this.maxLines = Math.max(options.maxLines ?? 8, this.lines);
  }

  /** @internal The text wrapped to `width`, kept until the text or the width changes. */
  wrap(width: number, measure: (s: string) => number): Line[] {
    const w = this.wrapped;
    if (w && w.text === this.text && w.width === width) return w.lines;
    const lines = wrap(this.text, width, measure);
    this.wrapped = { text: this.text, width, lines };
    return lines;
  }
}

const words = new Intl.Segmenter(undefined, { granularity: 'word' });

/**
 * Breaks `text` into lines no wider than `width`, after the spaces between words and at line
 * breaks. Spaces at the end of a line hang past it, and a word wider than the line breaks
 * between its characters.
 */
export function wrap(text: string, width: number, measure: (s: string) => number): Line[] {
  const lines: Line[] = [];
  let from = 0;
  for (const para of text.split('\n')) {
    const end = from + para.length;
    let start = from;
    let breakAt = start;
    for (const s of words.segment(para)) {
      const segEnd = from + s.index + s.segment.length;
      if (/^\s+$/.test(s.segment)) {
        breakAt = segEnd;
        continue;
      }
      if (measure(text.slice(start, segEnd)) <= width) continue;
      if (breakAt > start) {
        lines.push({ start, end: breakAt });
        start = breakAt;
      }
      while (start < segEnd && measure(text.slice(start, segEnd)) > width) {
        const stops = graphemeStops(text.slice(start, segEnd)).map(i => start + i);
        // At least one character a line, however narrow it is.
        let cut = stops[1]!;
        for (const stop of stops.slice(2)) {
          if (measure(text.slice(start, stop)) > width) break;
          cut = stop;
        }
        if (cut >= segEnd) break;
        lines.push({ start, end: cut });
        start = cut;
      }
      breakAt = start;
    }
    lines.push({ start, end });
    from = end + 1;
  }
  return lines;
}

/** The line that the caret at `i` is drawn on: at a wrap, the start of the next line. */
export function lineOf(lines: readonly Line[], i: number): number {
  for (let n = 0; n < lines.length - 1; n++) if (i < lines[n + 1]!.start) return n;
  return lines.length - 1;
}
