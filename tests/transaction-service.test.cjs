const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const typescript = require('typescript');

let DatabaseSync;
try {
  ({ DatabaseSync } = require('node:sqlite'));
} catch {
  // Keep the unit tests available on Node versions without built-in SQLite.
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

const { createTransaction, updateTransaction } = require('../src/core/transaction-service.ts');

const input = {
  transactionId: 'transaction-1',
  accountId: 'account-1',
  categoryId: 'category-1',
  type: 'expense',
  amountPaise: 12500,
  description: 'Updated payment',
  occurredAt: '2026-12-10T12:00:00',
};

function createDatabaseMock({
  failPaymentUpdate = false,
  missingTransaction = false,
  idCollisions = 0,
  missingAccount = false,
  missingCategory = false,
} = {}) {
  const calls = [];

  return {
    calls,
    async getFirstAsync(sql, ...parameters) {
      calls.push({ type: 'getFirst', sql, parameters });
      if (sql.includes('FROM accounts')) return missingAccount ? null : { id: input.accountId, archived_at: null };
      if (sql.includes('FROM categories')) return missingCategory ? null : { id: input.categoryId };
      if (sql.includes('SELECT id FROM transactions')) {
        if (idCollisions > 0) {
          idCollisions -= 1;
          return { id: 'already-in-use' };
        }
        return null;
      }
      if (sql.includes('FROM transactions') && !missingTransaction) return { account_id: input.accountId };
      return null;
    },
    async withTransactionAsync(callback) {
      calls.push({ type: 'begin' });
      await callback();
      calls.push({ type: 'commit' });
    },
    async runAsync(sql, ...parameters) {
      calls.push({ type: 'run', sql, parameters });

      if (
        failPaymentUpdate &&
        sql.includes('UPDATE commitment_payments')
      ) {
        throw new Error('payment update failed');
      }

      return { changes: 1 };
    },
  };
}

test('updates a linked payment date in the same transaction as its transaction', async () => {
  const database = createDatabaseMock();

  await updateTransaction(database, input);

  assert.deepEqual(
    database.calls.map((call) => call.type),
    ['begin', 'getFirst', 'getFirst', 'getFirst', 'run', 'run', 'commit']
  );
  assert.match(database.calls[4].sql, /UPDATE transactions/);
  assert.match(database.calls[5].sql, /UPDATE commitment_payments/);
  assert.deepEqual(database.calls[5].parameters, [
    input.occurredAt,
    input.transactionId,
  ]);
});

test('propagates a linked payment update failure so the transaction rolls back', async () => {
  const database = createDatabaseMock({ failPaymentUpdate: true });

  await assert.rejects(updateTransaction(database, input), /payment update failed/);
  assert.equal(database.calls.at(-1).type, 'run');
  assert.equal(database.calls.some((call) => call.type === 'commit'), false);
});

test('rejects invalid financial edit inputs before opening a database transaction', async () => {
  for (const invalid of [
    { amountPaise: 0 },
    { amountPaise: -1 },
    { amountPaise: 1.5 },
    { amountPaise: Number.MAX_SAFE_INTEGER + 1 },
    { occurredAt: '2026-02-30T12:00:00' },
    { type: 'transfer' },
    { categoryId: '' },
    { description: '   ' },
  ]) {
    const database = createDatabaseMock();
    await assert.rejects(updateTransaction(database, { ...input, ...invalid }));
    assert.deepEqual(database.calls, []);
  }
});

test('does not report a missing transaction as a successful edit', async () => {
  const database = createDatabaseMock({ missingTransaction: true });

  await assert.rejects(updateTransaction(database, input), /Transaction was not found/);
  assert.equal(database.calls.some((call) => call.sql?.includes('UPDATE transactions')), false);
  assert.equal(database.calls.some((call) => call.type === 'commit'), false);
});

test('creates a validated transaction and retries a colliding temporary ID', async () => {
  const database = createDatabaseMock({ idCollisions: 1 });
  const createInput = { ...input };
  delete createInput.transactionId;

  const id = await createTransaction(database, createInput);

  assert.match(id, /^txn_\d+_[a-z0-9]+$/);
  assert.equal(database.calls.filter(call => call.sql?.includes('SELECT id FROM transactions')).length, 2);
  assert.equal(database.calls.at(-2).type, 'run');
  assert.match(database.calls.at(-2).sql, /INSERT INTO transactions/);
  assert.equal(database.calls.at(-2).parameters[0], id);
  assert.equal(database.calls.at(-2).parameters[5], createInput.description);
});

test('transaction creation rejects invalid amounts and missing relationships', async () => {
  const createInput = { ...input };
  delete createInput.transactionId;
  for (const invalidAmount of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    const database = createDatabaseMock();
    await assert.rejects(createTransaction(database, { ...createInput, amountPaise: invalidAmount }));
    assert.equal(database.calls.some(call => call.type === 'begin'), false);
  }

  await assert.rejects(createTransaction(createDatabaseMock({ missingAccount: true }), createInput), /account was not found/);
  await assert.rejects(createTransaction(createDatabaseMock({ missingCategory: true }), createInput), /category matching/);
});

const sqliteTest = DatabaseSync ? test : test.skip;

function createSQLiteFixture() {
  const connection = new DatabaseSync(':memory:');
  connection.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE accounts (
      id TEXT PRIMARY KEY NOT NULL,
      archived_at TEXT
    );

    CREATE TABLE categories (
      id TEXT PRIMARY KEY NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('income', 'expense'))
    );

    CREATE TABLE transactions (
      id TEXT PRIMARY KEY NOT NULL,
      account_id TEXT NOT NULL,
      category_id TEXT,
      type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
      amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
      description TEXT NOT NULL,
      occurred_at TEXT NOT NULL,
      updated_at TEXT
    );

    CREATE TABLE financial_commitments (id TEXT PRIMARY KEY, start_date TEXT, commitment_type TEXT);
    CREATE TABLE commitment_payments (
      commitment_id TEXT,
      id TEXT PRIMARY KEY NOT NULL,
      transaction_id TEXT UNIQUE,
      amount_paise INTEGER NOT NULL,
      paid_at TEXT NOT NULL,
      FOREIGN KEY (transaction_id)
        REFERENCES transactions(id) ON DELETE SET NULL
    );

    CREATE TRIGGER validate_linked_commitment_transaction_update
    BEFORE UPDATE OF type, amount_paise ON transactions
    WHEN EXISTS (
      SELECT 1 FROM commitment_payments WHERE transaction_id = OLD.id
    )
    BEGIN
      SELECT CASE
        WHEN NEW.type != 'expense'
          OR EXISTS (
            SELECT 1 FROM commitment_payments
            WHERE transaction_id = OLD.id
              AND amount_paise != NEW.amount_paise
          )
        THEN RAISE(ABORT, 'Cannot invalidate a linked commitment payment')
      END;
    END;

    INSERT INTO transactions
      (id, account_id, category_id, type, amount_paise,
       description, occurred_at)
    VALUES
      ('transaction-1', 'account-1', 'category-1', 'expense', 12500,
       'Original payment', '2026-12-01T12:00:00');
    INSERT INTO accounts (id, archived_at) VALUES ('account-1', NULL);
    INSERT INTO categories (id, type) VALUES ('category-1', 'expense');

    INSERT INTO commitment_payments
      (id, transaction_id, amount_paise, paid_at)
    VALUES
      ('payment-1', 'transaction-1', 12500, '2026-12-01T12:00:00');
  `);

  const database = {
    async getFirstAsync(sql, ...parameters) {
      return connection.prepare(sql).get(...parameters) ?? null;
    },
    async withTransactionAsync(callback) {
      connection.exec('BEGIN IMMEDIATE');
      try {
        await callback();
        connection.exec('COMMIT');
      } catch (error) {
        connection.exec('ROLLBACK');
        throw error;
      }
    },
    async runAsync(sql, ...parameters) {
      return connection.prepare(sql).run(...parameters);
    },
  };

  return { connection, database };
}

sqliteTest('synchronizes linked payment dates against isolated SQLite', async () => {
  const { connection, database } = createSQLiteFixture();

  try {
    await updateTransaction(database, input);

    assert.equal(
      connection
        .prepare('SELECT occurred_at FROM transactions WHERE id = ?')
        .get(input.transactionId).occurred_at,
      input.occurredAt
    );
    assert.equal(
      connection
        .prepare('SELECT paid_at FROM commitment_payments WHERE id = ?')
        .get('payment-1').paid_at,
      input.occurredAt
    );
  } finally {
    connection.close();
  }
});

sqliteTest('rolls back transaction edits rejected by the linked-payment trigger', async () => {
  const { connection, database } = createSQLiteFixture();

  try {
    await assert.rejects(
      updateTransaction(database, {
        ...input,
        amountPaise: 13000,
      }),
      /Cannot invalidate a linked commitment payment/
    );

    const transaction = connection
      .prepare('SELECT amount_paise, description, occurred_at FROM transactions WHERE id = ?')
      .get(input.transactionId);
    assert.equal(transaction.amount_paise, 12500);
    assert.equal(transaction.description, 'Original payment');
    assert.equal(transaction.occurred_at, '2026-12-01T12:00:00');
    assert.equal(
      connection
        .prepare('SELECT paid_at FROM commitment_payments WHERE id = ?')
        .get('payment-1').paid_at,
      '2026-12-01T12:00:00'
    );
  } finally {
    connection.close();
  }
});

sqliteTest('rejects categories whose kind does not match the transaction kind', async () => {
  const { connection, database } = createSQLiteFixture();

  try {
    await assert.rejects(
      updateTransaction(database, { ...input, type: 'income' }),
      /category matching the transaction type/
    );
    assert.equal(
      connection.prepare('SELECT type FROM transactions WHERE id = ?').get(input.transactionId).type,
      'expense'
    );
  } finally {
    connection.close();
  }
});

sqliteTest('inserts a new transaction through the validated service', async () => {
  const { connection, database } = createSQLiteFixture();
  const createInput = { ...input };
  delete createInput.transactionId;

  try {
    const id = await createTransaction(database, createInput);
    const row = connection.prepare(
      'SELECT account_id, category_id, type, amount_paise, description, occurred_at FROM transactions WHERE id = ?'
    ).get(id);
    assert.deepEqual({ ...row }, {
      account_id: input.accountId,
      category_id: input.categoryId,
      type: input.type,
      amount_paise: input.amountPaise,
      description: input.description,
      occurred_at: input.occurredAt,
    });
  } finally {
    connection.close();
  }
});
