import { Color } from '../color.js';
import { Popup } from './popup.js';
import { Press } from './press.js';
export class ColorPicker {
    /** @internal */
    popup = new Popup(244);
    /** @internal */
    press = new Press();
    /** @internal */
    hue = 0;
    /** @internal */
    saturation = 0;
    /** @internal */
    brightness = 0;
    /** @internal */
    channelFocused = false;
    opacity = 1;
    constructor(color = Color.BLUE) {
        this.color = color;
    }
    get color() {
        return Color.fromHsv(this.hue, this.saturation, this.brightness).alpha(this.opacity);
    }
    set color(color) {
        const [h, s, v] = color.toHsv();
        // Gray has no hue and black has no saturation. Keep the user's last choice.
        if (s > 0)
            this.hue = h;
        if (v > 0)
            this.saturation = s;
        this.brightness = v;
        this.opacity = color.a;
    }
    get hex() {
        return '#' + this.color.toHex().toString(16).padStart(6, '0').toUpperCase();
    }
}
