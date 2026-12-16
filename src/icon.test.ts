import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ICONS } from './icon.ts';

// Path2D needs a browser, so this checks the paths the way it reads them: commands with numbers.
test('every icon is made of SVG paths on the 24 unit grid', () => {
  for (const [name, parts] of Object.entries(ICONS)) {
    assert.ok(parts.length > 0, name);
    for (const [, d] of parts) {
      assert.match(d, /^M[\d. MLCAZ-]+$/, name);
      const numbers = d.match(/-?\d+(\.\d+)?/g)!.map(Number);
      assert.ok(numbers.every(n => n >= 0 && n <= 24), name);
    }
  }
  assert.equal(Object.keys(ICONS).length, 51);
});
