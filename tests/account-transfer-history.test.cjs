const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const typescript = require('typescript');
const { DatabaseSync } = require('node:sqlite');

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

const { getAccountTransfer, getAccountTransferHistory } = require('../src/core/account-transfers.ts');

test('account transfer history separates direction and links corrected and voided rows', async () => {
  const connection = new DatabaseSync(':memory:');
  connection.exec(`
    CREATE TABLE accounts (id TEXT PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE account_transfers (
      id TEXT PRIMARY KEY,
      source_account_id TEXT NOT NULL,
      destination_account_id TEXT NOT NULL,
      amount_paise INTEGER NOT NULL,
      occurred_at TEXT NOT NULL,
      description TEXT NOT NULL,
      notes TEXT,
      status TEXT NOT NULL,
      voided_at TEXT,
      supersedes_transfer_id TEXT
    );
    INSERT INTO accounts VALUES ('main', 'Main account'), ('counterparty', 'Savings');
    INSERT INTO account_transfers VALUES
      ('old-in', 'counterparty', 'main', 1000, '2026-05-01', 'Initial deposit', NULL, 'voided', '2026-05-02', NULL),
      ('new-in', 'counterparty', 'main', 1200, '2026-05-01', 'Corrected deposit', NULL, 'posted', NULL, 'old-in'),
      ('void-out', 'main', 'counterparty', 300, '2026-05-03', 'Cancelled move', 'Duplicate', 'voided', '2026-05-03T12:00:00Z', NULL),
      ('other', 'counterparty', 'counterparty', 400, '2026-05-04', 'Other account', NULL, 'posted', NULL, NULL);
  `);
  const database = {
    async getAllAsync(sql, ...parameters) {
      return connection.prepare(sql).all(...parameters);
    },
    async getFirstAsync(sql, ...parameters) {
      return connection.prepare(sql).get(...parameters) ?? null;
    },
  };

  try {
    const history = await getAccountTransferHistory(database, 'main');
    const incoming = history.filter((row) => row.destination_account_id === 'main');
    const outgoing = history.filter((row) => row.source_account_id === 'main');
    assert.deepEqual(incoming.map((row) => row.id).sort(), ['new-in', 'old-in']);
    assert.deepEqual(outgoing.map((row) => row.id), ['void-out']);
    assert.equal(incoming.find((row) => row.id === 'old-in').superseded_by_transfer_id, 'new-in');
    assert.equal(incoming.find((row) => row.id === 'new-in').supersedes_transfer_id, 'old-in');
    assert.equal(outgoing[0].status, 'voided');
    assert.equal(outgoing[0].destination_account_name, 'Savings');
    assert.equal(outgoing[0].description, 'Cancelled move');
    assert.equal(outgoing[0].voided_at, '2026-05-03T12:00:00Z');

    const detail = await getAccountTransfer(database, 'old-in');
    assert.equal(detail.source_account_name, 'Savings');
    assert.equal(detail.destination_account_name, 'Main account');
    assert.equal(detail.superseded_by_transfer_id, 'new-in');
    await assert.rejects(getAccountTransferHistory(database, ''), /account ID is required/);
    await assert.rejects(getAccountTransfer(database, ''), /transfer ID is required/);
  } finally {
    connection.close();
  }
});
