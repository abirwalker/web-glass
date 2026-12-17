import { Color } from '../color.ts';
import { Popup } from './popup.ts';
import { Press } from './press.ts';

export class ColorPicker {
  /** @internal */
  readonly popup = new Popup(244);
  /** @internal */
  readonly press = new Press();
  /** @internal */
  hue = 0;
  /** @internal */
  saturation = 0;
  /** @internal */
  brightness = 0;
  /** @internal */
  channelFocused = false;
  private opacity = 1;

  constructor(color = Color.BLUE) {
    this.color = color;
  }

  get color(): Color {
    return Color.fromHsv(this.hue, this.saturation, this.brightness).alpha(this.opacity);
  }

  set color(color: Color) {
    const [h, s, v] = color.toHsv();
    // Gray has no hue and black has no saturation. Keep the user's last choice.
    if (s > 0) this.hue = h;
    if (v > 0) this.saturation = s;
    this.brightness = v;
    this.opacity = color.a;
  }

  get hex(): string {
    return '#' + this.color.toHex().toString(16).padStart(6, '0').toUpperCase();
  }
}
