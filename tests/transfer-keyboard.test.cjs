const assert = require('node:assert/strict');
const test = require('node:test');
const ts = require('typescript');
const fs = require('node:fs');
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, f);
const { keyboardVisibility } = require('../src/components/keyboard-visibility.ts');

test('overlay and resized keyboards reveal the input without double insets', () => {
  for (const height of [400, 480, 640, 820]) {
    const top = 112, keyboardTop = top + height * 0.52, fieldTop = top + height - 98;
    for (const viewport of [height, keyboardTop - top]) {
      const { overlap, y } = keyboardVisibility(top, viewport, keyboardTop, fieldTop, 54, 12);
      assert.equal(overlap, Math.max(0, top + viewport - keyboardTop));
      const visible = fieldTop - (y - 12);
      assert.ok(visible >= top && visible + 54 <= keyboardTop);
      assert.equal(keyboardVisibility(top, viewport, keyboardTop, visible, 54, y).y, y);
    }
  }
});

test('already visible field stays put and an upper clipped field scrolls back', () => {
  assert.equal(keyboardVisibility(76, 500, 420, 140, 60, 99).y, 99);
  assert.equal(keyboardVisibility(76, 500, 420, 55, 60, 10).y, 0);
});

test('a clipped amount is centered above the IME even with a tall safe area', () => {
  const target = keyboardVisibility(135, 735, 505, 640, 50, 0);
  assert.equal(640 - target.y + 25, (135 + 505) / 2);
});
