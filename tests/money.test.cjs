const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const typescript = require('typescript');

require.extensions['.ts'] = (module, filename) => {
  const source = fs.readFileSync(filename, 'utf8');
  const { outputText } = typescript.transpileModule(source, {
    compilerOptions: {
      module: typescript.ModuleKind.CommonJS,
      target: typescript.ScriptTarget.ES2022,
    },
  });

  module._compile(outputText, filename);
};

const { parseRupeesToPaise } = require('../src/core/money.ts');

test('converts rupees to integer paise without rounding extra decimals', () => {
  assert.equal(parseRupeesToPaise('12.34'), 1234);
  assert.equal(parseRupeesToPaise('1.005'), null);
  assert.equal(parseRupeesToPaise('0'), 0);
});

test('rejects non-finite and unsafe paise values', () => {
  assert.equal(parseRupeesToPaise('not an amount'), null);
  assert.equal(parseRupeesToPaise('Infinity'), null);
  assert.equal(parseRupeesToPaise('90071992547410'), null);
});
