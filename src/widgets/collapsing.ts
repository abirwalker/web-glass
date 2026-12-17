/**
 * A title that shows or hides the content under it, after rust-glass's widgets/collapsing.rs.
 * The content slides open from under the title and fades in, and the chevron turns to point down.
 */
import { Spring, tuning } from '../animation.ts';
import type { Theme } from '../theme.ts';
import { motionTuning } from './thumb.ts';

export class Collapsing {
  title: string;
  open: boolean;
  /** @internal Height of the content when it was last laid out; 0 before the first time. */
  height = 0;
  private readonly reveal: Spring;

  constructor(title: string, open = false) {
    this.title = title;
    this.open = open;
    this.reveal = new Spring(open ? 1 : 0);
  }

  /** @internal How far open, from 0 to about 1, and whether it is still moving. */
  frame(theme: Theme, dt: number): { t: number; moving: boolean } {
    const moving = this.reveal.step(this.open ? 1 : 0, motionTuning(theme, tuning(0.4, 0.84)), dt);
    return { t: this.reveal.value, moving };
  }
}
