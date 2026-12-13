import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Color } from './color.ts';

test('hex reads red, green and blue bytes', () => {
  assert.ok(Color.hex(0xff0000).equals(Color.rgb(1, 0, 0)));
  assert.equal(Color.hex(0x0a84ff).toHex(), 0x0a84ff);
});

test('hsv round trip', () => {
  for (const c of [Color.BLUE, Color.ORANGE, Color.PINK, Color.GREEN, Color.gray(0.4)]) {
    const [h, s, v] = c.toHsv();
    assert.equal(Color.fromHsv(h, s, v).toHex(), c.toHex());
  }
});

test('hue wraps around in both directions', () => {
  assert.equal(Color.fromHsv(-0.25, 1, 1).toHex(), Color.fromHsv(0.75, 1, 1).toHex());
  assert.equal(Color.fromHsv(1.5, 1, 1).toHex(), Color.fromHsv(0.5, 1, 1).toHex());
});

test('toHex clamps components outside 0 to 1', () => {
  assert.equal(Color.rgba(1.4, -0.2, 0.5, 1).toHex(), 0xff0080);
});
