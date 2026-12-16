const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const typescript = require('typescript');

let DatabaseSync;
try {
  ({ DatabaseSync } = require('node:sqlite'));
} catch {
  // Skip the SQLite integration test when node:sqlite is unavailable.
}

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

const { renameAccount } = require('../src/core/account-management.ts');

if (DatabaseSync) {
  test('renaming an account preserves its balance and linked transactions', async () => {
    const connection = new DatabaseSync(':memory:');
    connection.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE accounts (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        opening_balance_paise INTEGER NOT NULL
      );
      CREATE TABLE transactions (
        id TEXT PRIMARY KEY NOT NULL,
        account_id TEXT NOT NULL,
        amount_paise INTEGER NOT NULL,
        FOREIGN KEY(account_id) REFERENCES accounts(id)
      );
      INSERT INTO accounts
        (id, name, type, opening_balance_paise)
        VALUES ('run-unique-account', 'Old name', 'bank', 50000);
      INSERT INTO transactions (id, account_id, amount_paise)
        VALUES ('run-unique-transaction', 'run-unique-account', 1200);
    `);

    const database = {
      async runAsync(sql, ...parameters) {
        return connection.prepare(sql).run(...parameters);
      },
    };

    try {
      await renameAccount(database, 'run-unique-account', '  New name  ');
      const account = connection
        .prepare('SELECT name, type, opening_balance_paise FROM accounts WHERE id = ?')
        .get('run-unique-account');
      assert.equal(account.name, 'New name');
      assert.equal(account.type, 'bank');
      assert.equal(account.opening_balance_paise, 50000);
      assert.equal(
        connection
          .prepare('SELECT account_id FROM transactions WHERE id = ?')
          .get('run-unique-transaction').account_id,
        'run-unique-account'
      );
    } finally {
      connection.close();
    }
  });
} else {
  test.skip('account rename integration test requires node:sqlite', () => {});
}

test('account creation preserves integer paise and rejects invalid amounts before writes', { skip: !DatabaseSync }, async () => {
  const { createAccount } = require('../src/core/create-account.ts');
  const connection = new DatabaseSync(':memory:');
  try {
    connection.exec('CREATE TABLE accounts (id TEXT PRIMARY KEY, name TEXT, type TEXT, opening_balance_paise INTEGER)');
    const db = { runAsync: async (sql, ...args) => connection.prepare(sql).run(...args) };
    for (const type of ['cash', 'bank', 'wallet', 'credit']) {
      await createAccount(db, '  Test ' + type + '  ', type, 12345);
    }
    for (const invalid of [-1, 0.1, Number.MAX_SAFE_INTEGER + 1]) {
      await assert.rejects(createAccount(db, 'Test', 'cash', invalid));
    }
    await assert.rejects(createAccount(db, '  ', 'bank', 0));
    const rows = connection.prepare('SELECT * FROM accounts').all();
    assert.equal(rows.length, 4);
    for (const row of rows) {
      assert.equal(row.name, 'Test ' + row.type);
      assert.equal(row.opening_balance_paise, 12345);
    }
  } finally {
    connection.close();
  }
});
