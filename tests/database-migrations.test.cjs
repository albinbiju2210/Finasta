const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const typescript = require('typescript');

let DatabaseSync;
try {
  ({ DatabaseSync } = require('node:sqlite'));
} catch {
  // The migration integration test is skipped when built-in SQLite is absent.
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

const { initializeDatabase } = require('../src/core/database/index.ts');
const {
  createAccountTransfer,
  getAccountTransfers,
  replaceAccountTransfer,
  voidAccountTransfer,
} = require('../src/core/account-transfers.ts');
const { getAccountBalances } = require('../src/core/account-balances.ts');

function createLegacyDatabase() {
  const connection = new DatabaseSync(':memory:');
  connection.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE schema_migrations (
      version INTEGER PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO schema_migrations (version, name)
      VALUES (1, 'initial_finasta_schema');

    CREATE TABLE accounts (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('cash', 'bank', 'wallet', 'credit')),
      currency TEXT NOT NULL DEFAULT 'INR',
      opening_balance_paise INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE categories (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
      icon TEXT,
      is_default INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE transactions (
      id TEXT PRIMARY KEY NOT NULL,
      account_id TEXT NOT NULL,
      category_id TEXT,
      type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
      amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
      description TEXT NOT NULL,
      payment_method TEXT,
      occurred_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (account_id) REFERENCES accounts(id),
      FOREIGN KEY (category_id) REFERENCES categories(id)
    );

    CREATE TABLE financial_commitments (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      commitment_type TEXT NOT NULL CHECK (commitment_type IN (
        'emi', 'rent', 'credit_card', 'insurance', 'subscription',
        'utility', 'other'
      )),
      amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
      frequency TEXT NOT NULL CHECK (frequency IN (
        'weekly', 'monthly', 'quarterly', 'yearly', 'one_time', 'custom'
      )),
      start_date TEXT NOT NULL,
      next_due_date TEXT,
      end_date TEXT,
      total_installments INTEGER,
      remaining_installments INTEGER,
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      configuration_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE commitment_payments (
      id TEXT PRIMARY KEY NOT NULL,
      commitment_id TEXT NOT NULL,
      transaction_id TEXT,
      amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
      paid_at TEXT NOT NULL,
      due_date TEXT,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (commitment_id)
        REFERENCES financial_commitments(id) ON DELETE CASCADE,
      FOREIGN KEY (transaction_id)
        REFERENCES transactions(id) ON DELETE SET NULL
    );

    INSERT INTO accounts (id, name, type, opening_balance_paise)
      VALUES ('legacy-account', 'Legacy bank', 'bank', 123456);
    INSERT INTO financial_commitments
      (id, name, commitment_type, amount_paise, frequency, start_date)
      VALUES ('legacy-loan', 'Legacy loan', 'emi', 50000, 'monthly', '2025-01-01');
    INSERT INTO transactions
      (id, account_id, type, amount_paise, description, occurred_at)
      VALUES ('legacy-transaction', 'legacy-account', 'expense', 50000,
        'Legacy loan payment', '2025-02-01T12:00:00');
    INSERT INTO commitment_payments
      (id, commitment_id, transaction_id, amount_paise, paid_at)
      VALUES ('legacy-payment', 'legacy-loan', 'legacy-transaction', 50000,
        '2025-02-01T12:00:00');
  `);

  const database = {
    async execAsync(sql) {
      connection.exec(sql);
    },
    async runAsync(sql, ...parameters) {
      return connection.prepare(sql).run(...parameters);
    },
    async getFirstAsync(sql, ...parameters) {
      return connection.prepare(sql).get(...parameters) ?? null;
    },
    async getAllAsync(sql, ...parameters) {
      return connection.prepare(sql).all(...parameters);
    },
    async withTransactionAsync(callback) {
      connection.exec('BEGIN');
      try {
        await callback();
        connection.exec('COMMIT');
      } catch (error) {
        connection.exec('ROLLBACK');
        throw error;
      }
    },
  };

  return { connection, database };
}

if (DatabaseSync) {
  test('refuses to open a database marked with a newer schema version', async () => {
    const { connection, database } = createLegacyDatabase();
    try {
      connection.prepare('INSERT INTO schema_migrations (version, name) VALUES (9, ?)').run('future_schema');
      await assert.rejects(initializeDatabase(database), /requires schema version 9/);
      assert.equal(connection.prepare('SELECT COUNT(*) AS count FROM accounts').get().count, 1);
      assert.equal(connection.prepare('SELECT COUNT(*) AS count FROM schema_migrations').get().count, 2);
      assert.equal(connection.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'account_transfers'").get(), undefined);
    } finally {
      connection.close();
    }
  });

  test('version 5 transfers preserve ledger history and affect balances without transactions', async () => {
    const { connection, database } = createLegacyDatabase();
    try {
      await initializeDatabase(database);
      await database.runAsync(
        `INSERT INTO accounts (id, name, type, opening_balance_paise)
         VALUES ('transfer-destination', 'Destination', 'bank', 0)`
      );
      const input = {
        sourceAccountId: 'legacy-account',
        destinationAccountId: 'transfer-destination',
        amountPaise: 12345,
        occurredAt: '2025-03-02',
        description: 'Move funds',
      };
      const firstId = await createAccountTransfer(database, input);
      let balances = await getAccountBalances(database);
      assert.equal(balances.find((row) => row.id === 'legacy-account').current_balance_paise, 123456 - 50000 - 12345);
      assert.equal(balances.find((row) => row.id === 'transfer-destination').current_balance_paise, 12345);
      assert.equal(connection.prepare('SELECT COUNT(*) AS count FROM transactions').get().count, 1);

      const correctedId = await replaceAccountTransfer(database, firstId, {
        ...input,
        amountPaise: 10000,
        description: 'Corrected transfer',
      });
      const rows = await getAccountTransfers(database);
      assert.equal(rows.length, 2);
      assert.equal(rows.find((row) => row.id === firstId).status, 'voided');
      assert.equal(rows.find((row) => row.id === correctedId).supersedes_transfer_id, firstId);
      await initializeDatabase(database);
      assert.equal(connection.prepare('SELECT COUNT(*) AS count FROM account_transfers').get().count, 2);
      balances = await getAccountBalances(database);
      assert.equal(balances.find((row) => row.id === 'legacy-account').current_balance_paise, 123456 - 50000 - 10000);
      assert.equal(balances.find((row) => row.id === 'transfer-destination').current_balance_paise, 10000);

      await voidAccountTransfer(database, correctedId);
      balances = await getAccountBalances(database);
      assert.equal(balances.find((row) => row.id === 'legacy-account').current_balance_paise, 123456 - 50000);
      assert.equal(balances.find((row) => row.id === 'transfer-destination').current_balance_paise, 0);
      assert.equal(connection.prepare('SELECT COUNT(*) AS count FROM transactions').get().count, 1);
      assert.equal(connection.prepare('PRAGMA foreign_key_check').all().length, 0);
      assert.throws(
        () => connection.prepare("UPDATE accounts SET type = 'credit' WHERE id = 'legacy-account'").run(),
        /An account with transfer history cannot become credit/
      );
    } finally {
      connection.close();
    }
  });

  test('migrates version 1 data and preserves it across repeated initialization', async () => {
    const { connection, database } = createLegacyDatabase();

    try {
      await initializeDatabase(database);

      const payment = connection
        .prepare(`
          SELECT id, commitment_id, transaction_id, amount_paise,
                 installment_number, interest_paid_paise,
                 principal_paid_paise, unapplied_paise
          FROM commitment_payments
          WHERE id = 'legacy-payment'
        `)
        .get();

      assert.equal(payment.id, 'legacy-payment');
      assert.equal(payment.commitment_id, 'legacy-loan');
      assert.equal(payment.transaction_id, 'legacy-transaction');
      assert.equal(payment.amount_paise, 50000);
      assert.equal(payment.installment_number, null);
      assert.equal(payment.interest_paid_paise, 0);
      assert.equal(payment.principal_paid_paise, 0);
      assert.equal(payment.unapplied_paise, 0);

      await initializeDatabase(database);

      assert.equal(
        connection.prepare('SELECT COUNT(*) AS count FROM accounts').get().count,
        1
      );
      assert.equal(
        connection
          .prepare('SELECT COUNT(*) AS count FROM transactions')
          .get().count,
        1
      );
      assert.equal(
        connection
          .prepare('SELECT COUNT(*) AS count FROM commitment_payments')
          .get().count,
        1
      );
      assert.deepEqual(
        connection
          .prepare('SELECT version FROM schema_migrations ORDER BY version')
          .all()
          .map((row) => row.version),
        [1, 2, 3, 4, 5, 6, 7, 8]
      );
      assert.equal(
        connection.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name = 'account_transfers'").get().count,
        1
      );
      assert.equal(connection.prepare('SELECT COUNT(*) AS count FROM account_transfers').get().count, 0);
      assert.equal(connection.prepare('PRAGMA foreign_key_check').all().length, 0);
    } finally {
      connection.close();
    }
  });
} else {
  test.skip('version 1 migration integration test requires node:sqlite', () => {});
}
