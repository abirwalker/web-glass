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

export class TextField {
  text: string;
  placeholder: string;
  icon: Icon | null;
  clearButton: boolean;
  password: boolean;
  width: number | null;
  /** Where the selection started, in UTF-16 code units of {@link TextField.text}. */
  anchor = 0;
  /** Where the caret is, the other end of the selection. */
  caret = 0;
  /** @internal How far the text is scrolled left to keep the caret in view. */
  scroll = 0;
  /** @internal When the caret last moved, in seconds, so it shows solid while typing. */
  blink = 0;
  /** @internal Key of the field's glass for backdrop adaptation. */
  readonly key = newKey();

  constructor(text = '', options: TextFieldOptions = {}) {
    this.text = text;
    this.placeholder = options.placeholder ?? '';
    this.icon = options.icon ?? null;
    this.clearButton = options.clearButton ?? false;
    this.password = options.password ?? false;
    this.width = options.width ?? null;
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
}

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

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
