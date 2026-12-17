const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function adapter(file) {
  const source = fs.readFileSync(path.join(path.dirname(require.resolve('../package.json')), 'src/components/backup-files.ts'), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const api = {};
  const folder = { uri: 'content://com.android.externalstorage.documents/tree/test', createFile: () => file };
  const modules = {
    'expo-file-system': {
      Directory: { pickDirectoryAsync: async () => folder },
      File: { pickFileAsync: async () => ({ canceled: false, result: file }) },
    },
    'react-native': { Platform: { OS: 'android' } },
    '../core/recovery': { maximumBytes: 32 * 1024 * 1024 },
  };
  // Run the local adapter with a delayed SDK write and no device file access.
  require('node:vm').runInNewContext(outputText, { exports: api, require: key => modules[key] });
  return api;
}

test('Android export waits for completed write and rejects failed or mismatched readback', async () => {
  let stored = '', removed = 0;
  const file = { name: 'fixture.json', text: async () => stored, delete: () => { removed++; stored = ''; },
    write: async text => { await new Promise(resolve => setImmediate(resolve)); stored = text; } };
  const api = adapter(file);
  assert.match(await api.writeCopy('test',file.name), /saved and verified/);
  assert.equal(removed,0);
  file.write = async () => { throw Error('full'); };
  await assert.rejects(api.writeCopy('test',file.name), /full/);
  file.write = async () => {};
  assert.equal(removed,1);
  await assert.rejects(api.writeCopy('different',file.name), /Could not verify/);
  assert.equal(removed,2);
  file.delete=()=>{throw Error('unavailable');};
  await assert.rejects(api.writeCopy('different',file.name), /incomplete export/);
});

test('Android preview distinguishes a JSON filename from an opaque provider ID', async () => {
  const file = { name: 'msf:42', size: 2, text: async () => '{}' };
  const api = adapter(file);
  assert.equal((await api.chooseCopy()).name, 'Selected FINASTA backup');
  file.name = 'fixture.json';
  assert.equal((await api.chooseCopy()).name, file.name);
});
