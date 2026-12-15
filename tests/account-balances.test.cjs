const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const typescript = require('typescript');

let DatabaseSync;
try {
  ({ DatabaseSync } = require('node:sqlite'));
} catch {
  // Keep pure calculation coverage available on Node versions without SQLite.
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

const {
  getAccountBalances,
  getAvailableBalancePaise,
} = require('../src/core/account-balances.ts');

test('available balances sum cash, bank, and wallet activity but exclude credit', async () => {
  assert.equal(
    getAvailableBalancePaise([
      { current_balance_paise: 11000 },
      { current_balance_paise: 15000 },
      { current_balance_paise: null },
    ]),
    26000
  );
});

test('rejects unsafe account totals instead of rounding paise', () => {
  assert.throws(
    () =>
      getAvailableBalancePaise([
        { id: 'cash', current_balance_paise: Number.MAX_SAFE_INTEGER },
        { id: 'bank', current_balance_paise: 1 },
      ]),
    /Available balance exceeds the supported amount/
  );
});

if (DatabaseSync) {
  test('account balances reconcile opening amounts and transactions in isolated SQLite', async () => {
    const connection = new DatabaseSync(':memory:');
    connection.exec(`
      CREATE TABLE accounts (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        opening_balance_paise INTEGER NOT NULL,
        archived_at TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE transactions (
        id TEXT PRIMARY KEY,
        account_id TEXT NOT NULL,
        type TEXT NOT NULL CHECK(type IN ('income', 'expense')),
        amount_paise INTEGER NOT NULL,
        FOREIGN KEY(account_id) REFERENCES accounts(id)
      );
      CREATE TABLE account_transfers (
        id TEXT PRIMARY KEY,
        source_account_id TEXT NOT NULL,
        destination_account_id TEXT NOT NULL,
        amount_paise INTEGER NOT NULL,
        status TEXT NOT NULL
      );
      INSERT INTO accounts (id, name, type, opening_balance_paise, archived_at) VALUES
        ('cash', 'Cash', 'cash', 10000, NULL),
        ('bank', 'Bank', 'bank', 20000, NULL),
        ('wallet', 'Wallet', 'wallet', 5000, NULL),
        ('credit', 'Credit', 'credit', 40000, NULL);
      INSERT INTO transactions (id, account_id, type, amount_paise) VALUES
        ('income-1', 'cash', 'income', 3000),
        ('expense-1', 'cash', 'expense', 2000),
        ('expense-2', 'bank', 'expense', 5000),
        ('income-2', 'wallet', 'income', 2500),
        ('expense-3', 'credit', 'expense', 1000);
      INSERT INTO account_transfers VALUES
        ('transfer-1', 'cash', 'bank', 4000, 'posted'),
        ('transfer-2', 'wallet', 'cash', 500, 'posted'),
        ('transfer-voided', 'bank', 'cash', 9999, 'voided');
    `);

    const database = {
      async getAllAsync(sql) {
        return connection.prepare(sql).all();
      },
    };

    try {
      const accounts = await getAccountBalances(database);
      const balances = new Map(
        accounts.map((account) => [account.id, account.current_balance_paise])
      );

      assert.equal(balances.get('cash'), 7500);
      assert.equal(balances.get('bank'), 19000);
      assert.equal(balances.get('wallet'), 7000);
      assert.equal(balances.get('credit'), null);
      assert.equal(getAvailableBalancePaise(accounts), 33500);
    } finally {
      connection.close();
    }
  });
} else {
  test.skip('account balances reconcile against SQLite when node:sqlite is available', () => {});
}
