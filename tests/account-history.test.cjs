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

const { getAccountTransactionHistory } = require('../src/core/account-history.ts');

test('account transaction history lists only income and expense rows for that account', async () => {
  const connection = new DatabaseSync(':memory:');
  connection.exec(`
    CREATE TABLE categories (id TEXT PRIMARY KEY, name TEXT);
    CREATE TABLE transactions (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      category_id TEXT,
      type TEXT NOT NULL,
      amount_paise INTEGER NOT NULL,
      description TEXT NOT NULL,
      occurred_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE commitment_payments (id TEXT PRIMARY KEY, transaction_id TEXT);
    CREATE TABLE account_transfers (id TEXT PRIMARY KEY, source_account_id TEXT, destination_account_id TEXT);
    INSERT INTO categories VALUES ('food', 'Food'), ('salary', 'Salary');
    INSERT INTO transactions VALUES
      ('expense-1', 'cash', 'food', 'expense', 1500, 'Lunch', '2026-08-02', '2026-08-02'),
      ('income-1', 'cash', 'salary', 'income', 200000, 'Salary', '2026-08-01', '2026-08-01'),
      ('other-1', 'bank', 'food', 'expense', 300, 'Other account', '2026-08-03', '2026-08-03');
    INSERT INTO commitment_payments VALUES ('payment-1', 'expense-1');
    INSERT INTO account_transfers VALUES ('transfer-1', 'cash', 'bank');
  `);
  const database = {
    async getAllAsync(sql, ...parameters) {
      return connection.prepare(sql).all(...parameters);
    },
  };

  try {
    const rows = await getAccountTransactionHistory(database, 'cash');
    assert.deepEqual(rows.map((row) => row.id), ['expense-1', 'income-1']);
    assert.equal(rows[0].type, 'expense');
    assert.equal(rows[0].amount_paise, 1500);
    assert.equal(rows[0].category_name, 'Food');
    assert.equal(rows[0].is_commitment_payment, 1);
    assert.equal(rows[1].is_commitment_payment, 0);
    await assert.rejects(getAccountTransactionHistory(database, ''), /account ID is required/);
  } finally {
    connection.close();
  }
});
