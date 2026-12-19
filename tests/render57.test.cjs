// JS composition checks only. Device gfxinfo remains the performance gate.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

function render(OS, Version, optIn) {
  const host = ({ children, style, renderToHardwareTextureAndroid }) =>
    React.createElement('div', {
      'data-layer': renderToHardwareTextureAndroid || undefined,
      'data-blur': style?.flat?.().find(s => s?.filter)?.filter[0].blur,
    }, children);
  const mocks = {
    react: React, 'react/jsx-runtime': require('react/jsx-runtime'),
    'expo-blur': { BlurTargetView: host, BlurView: () => React.createElement('i', null, 'live') },
    'expo-glass-effect': { isLiquidGlassAvailable: () => false },
    'react-native': {
      Platform: { OS, Version }, StyleSheet: { create: s => s }, View: host, Text: host,
      useWindowDimensions: () => ({ width: 400, height: 900 }),
    },
    '@/constants/theme': { liquid: { layers: { control: { radius: 28, blur: 5 } } } },
  };
  const { outputText } = ts.transpileModule(readFileSync(require.resolve('../src/components/liquid.tsx'), 'utf8'), {
    fileName: 'liquid.tsx',
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const components = {};
  new Function('exports', 'require', outputText)(components, key => mocks[key]);
  return renderToStaticMarkup(React.createElement(components.LiquidScene, { cacheGlass: optIn },
    React.createElement(components.Lens), React.createElement('span', null, 'content')));
}

test('static samples are scoped to opted-in Android scenes and keep content separate', () => {
  const cached = render('android', 37, true);
  assert.match(cached, /data-blur="5"/);
  assert.doesNotMatch(cached, /live/);
  assert.match(cached, /<span>content<\/span>$/);
  assert.match(render('android', 37, false), /live/);
  assert.match(render('ios', 18, true), /live/);
  assert.doesNotMatch(render('android', 30, true), /data-blur|live/);
});
