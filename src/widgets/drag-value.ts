import { Press } from './press.ts';

export interface DragValueOptions {
  min?: number;
  max?: number;
  /** Value added per horizontal point or arrow key press. */
  speed?: number;
  /** Display precision. Smaller movements still accumulate. */
  decimals?: number;
  suffix?: string;
}

export class DragValue {
  readonly min: number;
  readonly max: number;
  readonly speed: number;
  readonly decimals: number;
  readonly suffix: string;
  /** @internal */
  readonly press = new Press();
  private current: number;
  private roundingError = 0;

  constructor(value: number, options: DragValueOptions = {}) {
    this.min = options.min ?? -Number.MAX_VALUE;
    this.max = options.max ?? Number.MAX_VALUE;
    this.speed = options.speed ?? 0.1;
    this.decimals = options.decimals ?? 1;
    this.suffix = options.suffix ?? '';
    if (![this.min, this.max, this.speed, value].every(Number.isFinite) || this.min > this.max || this.speed <= 0) {
      throw new RangeError('Expected finite values, ordered bounds and a positive speed');
    }
    if (!Number.isInteger(this.decimals) || this.decimals < 0 || this.decimals > 100) {
      throw new RangeError('Expected 0 to 100 decimal places');
    }
    this.current = Math.max(this.min, Math.min(this.max, value));
  }

  get value() {
    return this.current;
  }

  set value(value: number) {
    if (!Number.isFinite(value)) return;
    this.current = Math.max(this.min, Math.min(this.max, value));
    this.roundingError = 0;
  }

  get text(): string {
    const fixed = this.current.toFixed(this.decimals);
    return (Number(fixed) === 0 ? fixed.replace(/^-/, '') : fixed) + this.suffix;
  }

  /** @internal */
  adjust(points: number) {
    if (!points) return;
    // Carry rounding error across fractional steps without discarding significant digits.
    const delta = points * this.speed - this.roundingError;
    const next = this.current + delta;
    this.roundingError = next > this.min && next < this.max ? (next - this.current) - delta : 0;
    this.current = Math.max(this.min, Math.min(this.max, next));
  }
}
