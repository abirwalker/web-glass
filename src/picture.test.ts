import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitPicture } from './picture.ts';

test('cover crops the sides of a wide picture and the ends of a tall one', () => {
  assert.deepEqual(fitPicture(200, 100, 50, 50, 'cover'), { box: [0, 0, 1, 1], uv: [0.25, 0, 0.75, 1] });
  assert.deepEqual(fitPicture(100, 200, 50, 50, 'cover'), { box: [0, 0, 1, 1], uv: [0, 0.25, 1, 0.75] });
});

test('contain letterboxes the picture and shows all of it', () => {
  assert.deepEqual(fitPicture(200, 100, 50, 50, 'contain'), { box: [0, 0.25, 1, 0.75], uv: [0, 0, 1, 1] });
  assert.deepEqual(fitPicture(100, 200, 50, 50, 'contain'), { box: [0.25, 0, 0.75, 1], uv: [0, 0, 1, 1] });
});

test('fill, and a picture of the box shape, show all of it in all of the box', () => {
  const whole = { box: [0, 0, 1, 1], uv: [0, 0, 1, 1] };
  assert.deepEqual(fitPicture(200, 100, 50, 50, 'fill'), whole);
  assert.deepEqual(fitPicture(200, 100, 100, 50, 'cover'), whole);
  assert.deepEqual(fitPicture(200, 100, 100, 50, 'contain'), whole);
});
