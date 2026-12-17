import { Button } from './button.ts';

export interface StepperOptions {
  min?: number;
  max?: number;
  step?: number;
  text?: (value: number) => string;
}

export class Stepper {
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly text?: (value: number) => string;
  /** @internal */
  readonly minus = new Button('', { icon: 'Minus' });
  /** @internal */
  readonly plus = new Button('', { icon: 'Plus' });
  private current: number;
  private repeatAt = Infinity;

  constructor(value: number, options: StepperOptions = {}) {
    this.min = options.min ?? 0;
    this.max = options.max ?? 100;
    this.step = options.step ?? 1;
    this.text = options.text;
    if (![this.min, this.max, this.step, value].every(Number.isFinite) || this.min > this.max || this.step <= 0) {
      throw new RangeError('Expected finite values, ordered bounds and a positive step');
    }
    this.current = Math.max(this.min, Math.min(this.max, value));
  }

  get value() {
    return this.current;
  }

  set value(value: number) {
    if (Number.isFinite(value)) this.current = Math.max(this.min, Math.min(this.max, value));
  }

  nudge(direction: -1 | 1) {
    // Avoid exposing decimal drift such as 0.30000000000000004 in labels.
    this.value = Number((this.value + direction * this.step).toPrecision(15));
  }

  /** @internal Seconds until the next repeat, or Infinity when idle. */
  hold(direction: -1 | 1, pressed: boolean, held: boolean, now: number): number {
    if (pressed || (held && now >= this.repeatAt)) {
      this.nudge(direction);
      this.repeatAt = now + (pressed ? 0.4 : 0.08);
    }
    if (!held || (direction < 0 ? this.value <= this.min : this.value >= this.max)) this.repeatAt = Infinity;
    return this.repeatAt - now;
  }
}
