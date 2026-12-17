/**
 * A single line text field, after rust-glass's widgets/text_edit.rs. A glass capsule over
 * content, a fill on glass. Typing, the IME, the clipboard and undo come from the context's
 * {@link TextHost}; the field keeps the text and the selection and draws them. {@link Ui.textField}
 * adds it.
 */
import { newKey } from '../adapt.ts';
import type { Icon } from '../icon.ts';

export interface TextFieldOptions {
  /** Shown while it is empty. */
  placeholder?: string;
  /** Drawn at the start, such as `Search`. */
  icon?: Icon;
  /** Shows a button that clears the text while there is some. */
  clearButton?: boolean;
  /** Shows dots instead of the text. */
  password?: boolean;
  /** Width in points. By default it takes the available width, from 80 to 420. */
  width?: number;
}

/** Text with a selection, edited through the context's text host. {@link TextField} and `TextArea` extend it. */
export class EditableText {
  text: string;
  placeholder: string;
  width: number | null;
  /** Where the selection started, in UTF-16 code units of {@link EditableText.text}. */
  anchor = 0;
  /** Where the caret is, the other end of the selection. */
  caret = 0;
  /** @internal When the caret last moved, in seconds, so it shows solid while typing. */
  blink = 0;
  /** @internal Key of the glass for backdrop adaptation. */
  readonly key = newKey();
  // What a double or triple press selected, which a drag then extends by whole words or paragraphs.
  private unit: { start: number; end: number; presses: number } | null = null;

  constructor(text: string, placeholder: string, width: number | null) {
    this.text = text;
    this.placeholder = placeholder;
    this.width = width;
    this.anchor = this.caret = text.length;
  }

  /** The selection as `[start, end]`, start first. */
  selection(): [number, number] {
    return this.anchor <= this.caret ? [this.anchor, this.caret] : [this.caret, this.anchor];
  }

  /** Selects from `anchor` to `caret`, kept inside the text and on character boundaries. */
  select(anchor: number, caret: number) {
    const stops = graphemeStops(this.text);
    this.anchor = snap(stops, anchor);
    this.caret = snap(stops, caret);
  }

  /**
   * @internal The pointer went down at offset `i`, `presses` in a row: one places the caret,
   * two select a word and three a paragraph.
   */
  press(i: number, presses: number) {
    this.unit = null;
    if (presses < 2) {
      this.anchor = this.caret = i;
      return;
    }
    const [start, end] = presses === 2 ? wordAt(this.text, i) : paragraphAt(this.text, i);
    this.unit = { start, end, presses };
    this.anchor = start;
    this.caret = end;
  }

  /** @internal The pointer held since the press is at offset `i`. */
  drag(i: number) {
    const u = this.unit;
    if (!u) {
      this.caret = i;
      return;
    }
    const [start, end] = u.presses === 2 ? wordAt(this.text, i) : paragraphAt(this.text, i);
    if (i < u.start) [this.anchor, this.caret] = [u.end, start];
    else [this.anchor, this.caret] = [u.start, Math.max(end, u.end)];
  }
}

export class TextField extends EditableText {
  icon: Icon | null;
  clearButton: boolean;
  password: boolean;
  /** @internal How far the text is scrolled left to keep the caret in view. */
  scroll = 0;

  constructor(text = '', options: TextFieldOptions = {}) {
    super(text, options.placeholder ?? '', options.width ?? null);
    this.icon = options.icon ?? null;
    this.clearButton = options.clearButton ?? false;
    this.password = options.password ?? false;
  }
}

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const words = new Intl.Segmenter(undefined, { granularity: 'word' });

/** The word, or the run of spaces or the mark, at offset `i` of `text`, as `[start, end]`. */
export function wordAt(text: string, i: number): [number, number] {
  if (!text) return [0, 0];
  // At the end, or just after a word, the caret's word is the one before it.
  const at = Math.min(i, text.length - 1);
  const s = words.segment(text).containing(at);
  if (!s) return [i, i];
  const start = s.index;
  const end = start + s.segment.length;
  if (i === start && i > 0 && !s.isWordLike) {
    const before = words.segment(text).containing(i - 1);
    if (before?.isWordLike) return [before.index, before.index + before.segment.length];
  }
  return [start, end];
}

/** The line of `text` between line breaks around offset `i`, as `[start, end]`. */
export function paragraphAt(text: string, i: number): [number, number] {
  const start = text.lastIndexOf('\n', i - 1) + 1;
  const next = text.indexOf('\n', i);
  return [start, next < 0 ? text.length : next];
}

/** Offsets in `text` where the caret can stop: 0, each character boundary, and the end. */
export function graphemeStops(text: string): number[] {
  const stops = [0];
  for (const s of segmenter.segment(text)) if (s.index > 0) stops.push(s.index);
  if (text.length > 0) stops.push(text.length);
  return stops;
}

// The stop nearest to `i`.
function snap(stops: readonly number[], i: number): number {
  let best = 0;
  for (const s of stops) if (Math.abs(s - i) < Math.abs(best - i)) best = s;
  return best;
}
