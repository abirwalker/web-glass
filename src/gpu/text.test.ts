import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cssFont } from './text.ts';

test('cssFont defaults to weight 400 in the system font', () => {
  assert.equal(cssFont({ size: 14 }, 14), '400 14px system-ui, sans-serif');
});

test('cssFont respects an explicit weight and family', () => {
  assert.equal(cssFont({ size: 14, weight: 600, family: 'Georgia, serif' }, 14), '600 14px Georgia, serif');
});

test('cssFont puts the pixel size, not the point size, in the string', () => {
  assert.equal(cssFont({ size: 14 }, 28), '400 28px system-ui, sans-serif');
});
