import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Rect, rect, smoothstep, vec2 } from './geometry.ts';

test('union with nothing is identity', () => {
  const r = rect(1, 2, 3, 4);
  assert.ok(Rect.NOTHING.union(r).equals(r));
});

test('clampInside moves without resizing', () => {
  const r = rect(90, -5, 20, 10).clampInside(rect(0, 0, 100, 100));
  assert.ok(r.equals(rect(80, 0, 20, 10)));
});

test('a rectangle larger than its outer keeps its top left inside', () => {
  const r = rect(-30, -30, 200, 200).clampInside(rect(0, 0, 100, 100));
  assert.ok(r.equals(rect(0, 0, 200, 200)));
});

test('contains leaves the right and bottom edges outside', () => {
  const r = rect(0, 0, 10, 10);
  assert.ok(r.contains(vec2(0, 0)));
  assert.ok(!r.contains(vec2(10, 5)));
  assert.ok(!r.contains(vec2(5, 10)));
});

test('touching rectangles do not intersect, and their overlap is empty', () => {
  const a = rect(0, 0, 10, 10);
  const b = rect(10, 0, 10, 10);
  assert.ok(!a.intersects(b));
  assert.ok(!a.intersect(b).isPositive());
});

test('snap rounds to whole physical pixels', () => {
  assert.ok(rect(0.3, 0.6, 10.2, 10).snap(2).equals(rect(0.5, 0.5, 10, 10)));
});

test('normalized keeps a zero vector at zero', () => {
  assert.ok(vec2(0, 0).normalized().equals(vec2(0, 0)));
  assert.equal(vec2(3, 4).normalized().length(), 1);
});

test('smoothstep clamps outside its edges', () => {
  assert.equal(smoothstep(0, 1, -1), 0);
  assert.equal(smoothstep(0, 1, 2), 1);
  assert.equal(smoothstep(0, 1, 0.5), 0.5);
});
