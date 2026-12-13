import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Color } from './color.ts';
import { rect, vec2 } from './geometry.ts';
import { Corner, Glass, glassShape, Material } from './material.ts';

test('a plain number is a continuous radius', () => {
  const size = vec2(100, 40);
  assert.deepEqual(Corner.resolve(8, size), Corner.resolve(Corner.radius(8), size));
});

test('a continuous corner with room reaches past its radius on a steeper curve', () => {
  const [r, power] = Corner.resolve(10, vec2(100, 100));
  assert.ok(Math.abs(r.x - 13.5) < 1e-9 && Math.abs(power - 2.83) < 1e-9);
});

test('a continuous corner without room stays a circle', () => {
  const [r, power] = Corner.resolve(10, vec2(20, 20));
  assert.equal(r.x, 10);
  assert.equal(power, 2);
});

test('a nearly square capsule is a circle, a long one is squared off', () => {
  const [round, roundPower] = Corner.resolve(Corner.CAPSULE, vec2(40, 40));
  assert.equal(round.x, 20);
  assert.equal(roundPower, 2);
  const [long, longPower] = Corner.resolve(Corner.CAPSULE, vec2(200, 40));
  assert.ok(Math.abs(long.x - 23.2) < 1e-9 && long.y === 20);
  assert.ok(Math.abs(longPower - 2.18) < 1e-9);
});

test('circular corners never pass half the short side', () => {
  assert.equal(Corner.resolve(Corner.circular(50), vec2(60, 30))[0].x, 15);
});

test('presets inherit from the one they are based on', () => {
  assert.equal(Material.CLEAR.shadow, Material.REGULAR.shadow);
  assert.equal(Material.BLOB.glassTintResponse, Material.LENS.glassTintResponse);
  assert.equal(Material.BLOB_LABELS.pinchWidth, Material.BLOB.pinchWidth);
});

test('scaling grows lengths and leaves the rest', () => {
  const m = Material.scaled(Material.REGULAR, 2);
  assert.equal(m.refraction, 34);
  assert.equal(m.shadowY, 12);
  assert.ok(Math.abs(m.rimWidth - 0.8 * Math.SQRT2) < 1e-9);
  assert.equal(m.saturation, Material.REGULAR.saturation);
  assert.equal(Material.scaled(Material.REGULAR, 0.5).rimWidth, Material.REGULAR.rimWidth);
});

test('mixing materials fades a tint in from nothing', () => {
  const tinted = Material.tinted(Material.REGULAR, Color.BLUE.alpha(0.4));
  const half = Material.lerp(Material.REGULAR, tinted, 0.5);
  assert.ok(half.tint?.equals(Color.BLUE.alpha(0.2)));
  assert.equal(Material.lerp(Material.REGULAR, Material.THICK, 1).blur, Material.THICK.blur);
  assert.deepEqual(Material.lerp(Material.REGULAR, Material.REGULAR, 0.3), Material.REGULAR);
});

test('presets cannot be changed by accident', () => {
  assert.ok(Object.isFrozen(Material.REGULAR));
});

test('a glass element bounds all its shapes and clamps what it is given', () => {
  const glass = Glass.group([glassShape(rect(0, 0, 10, 10), 4), glassShape(rect(30, 5, 10, 10), 4)], Material.REGULAR)
    .withPresence(1.5)
    .glow(vec2(5, 5), 0.0005);
  assert.ok(glass.bounds().equals(rect(0, 0, 40, 15)));
  assert.equal(glass.presence, 1);
  assert.equal(glass.glowAt, null);
});
