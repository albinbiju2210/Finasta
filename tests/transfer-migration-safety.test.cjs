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

const { initializeDatabase } = require('../src/core/database/index.ts');

function createFacade(connection, beforeExec = () => {}, afterRun = () => {}) {
  return {
    async execAsync(sql) {
      beforeExec(sql);
      connection.exec(sql);
    },
    async runAsync(sql, ...parameters) {
      const result = connection.prepare(sql).run(...parameters);
      afterRun(sql, parameters);
      return result;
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
}

const { createV6 } = require('../scripts/ledger-fixture.cjs');

const V5_TRIGGERS = [
  'account_transfers_credit_insert',
  'account_transfers_credit_update',
  'accounts_prevent_credit_with_transfer',
  'account_transfers_replacement_insert',
  'account_transfers_immutable_details',
  'account_transfers_void_once',
  'account_transfers_no_delete',
];
const V6_TRIGGERS = [
  'transactions_reject_archived_account_insert',
  'transactions_reject_archived_account_update',
  'transfers_reject_archived_accounts_insert',
  'transfers_reject_archived_accounts_update',
  'savings_contributions_reject_archived_account_insert',
  'savings_contributions_reject_archived_account_update',
  'commitment_payments_reject_archived_account_insert',
  'commitment_payments_reject_archived_account_update',
  'accounts_prevent_delete_with_history',
];

async function removeVersion6(database) {
  for (const trigger of V6_TRIGGERS) {
    await database.execAsync(`DROP TRIGGER ${trigger}`);
  }
  await database.execAsync(`
    DROP INDEX idx_accounts_archived;
    ALTER TABLE accounts DROP COLUMN archived_at;
    DELETE FROM schema_migrations WHERE version = 6;
  `);
}

async function createVersion4Fixture() {
  const connection = new DatabaseSync(':memory:');
  const database = createFacade(connection);
  await createV6(database);
  await database.runAsync(
    `INSERT INTO accounts (id, name, type, opening_balance_paise)
     VALUES ('fixture-account', 'Fixture account', 'bank', 998877)`
  );
  await database.runAsync(
    `INSERT INTO transactions (
      id, account_id, type, amount_paise, description, occurred_at
    ) VALUES ('fixture-transaction', 'fixture-account', 'expense', 12345,
      'Existing record', '2025-08-09')`
  );
  await removeVersion6(database);
  for (const trigger of V5_TRIGGERS) {
    await database.execAsync(`DROP TRIGGER ${trigger}`);
  }
  await database.execAsync(`
    DROP INDEX idx_account_transfers_source_date;
    DROP INDEX idx_account_transfers_destination_date;
    DROP INDEX idx_account_transfers_status_date;
    DROP TABLE account_transfers;
    DELETE FROM schema_migrations WHERE version = 5;
  `);
  return { connection, database };
}

async function createVersion5Fixture() {
  const connection = new DatabaseSync(':memory:');
  const database = createFacade(connection);
  await createV6(database);
  await database.runAsync(
    `INSERT INTO accounts (id, name, type, opening_balance_paise)
     VALUES ('fixture-account', 'Fixture account', 'bank', 998877)`
  );
  await database.runAsync(
    `INSERT INTO transactions (
      id, account_id, type, amount_paise, description, occurred_at
    ) VALUES ('fixture-transaction', 'fixture-account', 'expense', 12345,
      'Existing record', '2025-08-09')`
  );
  await database.execAsync(`
    INSERT INTO accounts (id, name, type, opening_balance_paise)
      VALUES ('fixture-destination', 'Destination', 'cash', 0);
    INSERT INTO account_transfers
      (id, source_account_id, destination_account_id, amount_paise,
       occurred_at, description)
      VALUES ('fixture-transfer', 'fixture-account', 'fixture-destination',
        2000, '2025-08-10', 'Existing transfer');
    INSERT INTO financial_commitments
      (id, name, commitment_type, amount_paise, frequency, start_date)
      VALUES ('fixture-commitment', 'Fixture commitment', 'other', 12345,
        'monthly', '2025-01-01');
    INSERT INTO commitment_payments
      (id, commitment_id, transaction_id, amount_paise, paid_at)
      VALUES ('fixture-payment', 'fixture-commitment', 'fixture-transaction',
        12345, '2025-08-09');
    INSERT INTO savings_goals (id, name, target_amount_paise, start_date)
      VALUES ('fixture-goal', 'Fixture goal', 100000, '2025-01-01');
    INSERT INTO savings_contributions
      (id, goal_id, account_id, amount_paise, contributed_at)
      VALUES ('fixture-contribution', 'fixture-goal', 'fixture-account',
        3000, '2025-08-11');
  `);
  await removeVersion6(database);
  return { connection, database };
}

test('fresh initialization creates transfer and archive schemas through migration 6', async () => {
  const connection = new DatabaseSync(':memory:');
  const database = createFacade(connection);
  try {
    await initializeDatabase(database);
    const version = connection.prepare(
      'SELECT name FROM schema_migrations WHERE version = 6'
    ).get();
    assert.equal(version.name, 'account_archival');
    assert.ok(connection.prepare('PRAGMA table_info(accounts)').all().some((column) => column.name === 'archived_at'));
    assert.equal(connection.prepare(
      "SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name = 'account_transfers'"
    ).get().count, 1);
    assert.equal(connection.prepare('PRAGMA foreign_key_check').all().length, 0);
  } finally {
    connection.close();
  }
});

test('migration from version 5 adds archival without changing account or transaction records', async () => {
  const { connection, database } = await createVersion5Fixture();
  try {
    assert.equal(connection.prepare('SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1').get().version, 5);
    await initializeDatabase(database);
    assert.deepEqual(
      { ...connection.prepare('SELECT id, name, type, opening_balance_paise, archived_at FROM accounts WHERE id = ?').get('fixture-account') },
      { id: 'fixture-account', name: 'Fixture account', type: 'bank', opening_balance_paise: 998877, archived_at: null }
    );
    assert.equal(connection.prepare('SELECT source_account_id FROM account_transfers WHERE id = ?').get('fixture-transfer').source_account_id, 'fixture-account');
    assert.equal(connection.prepare('SELECT transaction_id FROM commitment_payments WHERE id = ?').get('fixture-payment').transaction_id, 'fixture-transaction');
    assert.equal(connection.prepare('SELECT account_id FROM savings_contributions WHERE id = ?').get('fixture-contribution').account_id, 'fixture-account');
    assert.deepEqual(
      { ...connection.prepare('SELECT id, account_id, type, amount_paise, description, occurred_at FROM transactions WHERE id = ?').get('fixture-transaction') },
      { id: 'fixture-transaction', account_id: 'fixture-account', type: 'expense', amount_paise: 12345, description: 'Existing record', occurred_at: '2025-08-09' }
    );
    assert.equal(connection.prepare('SELECT name FROM schema_migrations WHERE version = 6').get().name, 'account_archival');
    assert.equal(connection.prepare('PRAGMA foreign_key_check').all().length, 0);
  } finally {
    connection.close();
  }
});

test('migration from a version 4 schema preserves existing accounts and transactions', async () => {
  const { connection, database } = await createVersion4Fixture();
  try {
    assert.equal(connection.prepare('SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1').get().version, 4);
    await initializeDatabase(database);
    assert.deepEqual(
      { ...connection.prepare('SELECT id, name, type, opening_balance_paise FROM accounts WHERE id = ?').get('fixture-account') },
      { id: 'fixture-account', name: 'Fixture account', type: 'bank', opening_balance_paise: 998877 }
    );
    assert.deepEqual(
      { ...connection.prepare('SELECT id, account_id, type, amount_paise, description, occurred_at FROM transactions WHERE id = ?').get('fixture-transaction') },
      { id: 'fixture-transaction', account_id: 'fixture-account', type: 'expense', amount_paise: 12345, description: 'Existing record', occurred_at: '2025-08-09' }
    );
    assert.equal(connection.prepare('SELECT COUNT(*) AS count FROM account_transfers').get().count, 0);
    assert.equal(connection.prepare('PRAGMA foreign_key_check').all().length, 0);
  } finally {
    connection.close();
  }
});

test('a mid-migration DDL failure rolls back v5 objects and marker, then can retry', async () => {
  const { connection, database } = await createVersion4Fixture();
  try {
    connection.exec(`
      CREATE TRIGGER account_transfers_credit_insert
      BEFORE INSERT ON accounts BEGIN SELECT 1; END;
    `);
    await assert.rejects(
      initializeDatabase(database),
      /trigger account_transfers_credit_insert already exists/
    );
    assert.equal(connection.prepare(
      "SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name = 'account_transfers'"
    ).get().count, 0);
    assert.equal(connection.prepare(
      'SELECT COUNT(*) AS count FROM schema_migrations WHERE version = 5'
    ).get().count, 0);
    assert.equal(connection.prepare(
      "SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'index' AND name = 'idx_account_transfers_source_date'"
    ).get().count, 0);
    assert.equal(connection.prepare('SELECT COUNT(*) AS count FROM accounts WHERE id = ?').get('fixture-account').count, 1);
    assert.equal(connection.prepare('SELECT COUNT(*) AS count FROM transactions WHERE id = ?').get('fixture-transaction').count, 1);

    await database.execAsync('DROP TRIGGER account_transfers_credit_insert');
    await initializeDatabase(database);
    assert.equal(connection.prepare('SELECT COUNT(*) AS count FROM account_transfers').get().count, 0);
    assert.equal(connection.prepare('SELECT COUNT(*) AS count FROM schema_migrations WHERE version = 5').get().count, 1);
  } finally {
    connection.close();
  }
});

test('a failure after inserting migration 5 marker rolls back marker and schema objects', async () => {
  const { connection, database } = await createVersion4Fixture();
  try {
    let didFail = false;
    const failingDatabase = createFacade(connection, undefined, (sql, parameters) => {
      if (!didFail && sql.includes('INSERT INTO schema_migrations') && parameters[0] === 5) {
        didFail = true;
        throw new Error('injected failure after migration marker insert');
      }
    });
    await assert.rejects(
      initializeDatabase(failingDatabase),
      /injected failure after migration marker insert/
    );
    assert.equal(connection.prepare(
      "SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name = 'account_transfers'"
    ).get().count, 0);
    assert.equal(connection.prepare(
      'SELECT COUNT(*) AS count FROM schema_migrations WHERE version = 5'
    ).get().count, 0);
    assert.equal(connection.prepare('SELECT COUNT(*) AS count FROM accounts WHERE id = ?').get('fixture-account').count, 1);
    assert.equal(connection.prepare('SELECT COUNT(*) AS count FROM transactions WHERE id = ?').get('fixture-transaction').count, 1);

    await initializeDatabase(database);
    assert.equal(connection.prepare('SELECT COUNT(*) AS count FROM account_transfers').get().count, 0);
    assert.equal(connection.prepare('SELECT COUNT(*) AS count FROM schema_migrations WHERE version = 5').get().count, 1);
  } finally {
    connection.close();
  }
});

test('a migration 6 DDL failure rolls back archived_at and marker, then retries cleanly', async () => {
  const { connection, database } = await createVersion5Fixture();
  try {
    connection.exec(`
      CREATE TRIGGER transactions_reject_archived_account_insert
      BEFORE INSERT ON accounts BEGIN SELECT 1; END;
    `);
    await assert.rejects(
      initializeDatabase(database),
      /trigger transactions_reject_archived_account_insert already exists/
    );
    assert.equal(connection.prepare('PRAGMA table_info(accounts)').all().some((column) => column.name === 'archived_at'), false);
    assert.equal(connection.prepare('SELECT COUNT(*) AS count FROM schema_migrations WHERE version = 6').get().count, 0);
    assert.equal(connection.prepare('SELECT COUNT(*) AS count FROM sqlite_master WHERE type = ? AND name = ?').get('index', 'idx_accounts_archived').count, 0);
    assert.equal(connection.prepare('SELECT COUNT(*) AS count FROM accounts WHERE id = ?').get('fixture-account').count, 1);
    assert.equal(connection.prepare('SELECT COUNT(*) AS count FROM transactions WHERE id = ?').get('fixture-transaction').count, 1);

    await database.execAsync('DROP TRIGGER transactions_reject_archived_account_insert');
    await initializeDatabase(database);
    assert.ok(connection.prepare('PRAGMA table_info(accounts)').all().some((column) => column.name === 'archived_at'));
    assert.equal(connection.prepare('SELECT COUNT(*) AS count FROM schema_migrations WHERE version = 6').get().count, 1);
  } finally {
    connection.close();
  }
});

test('failure after migration 6 marker insert rolls back its marker and column', async () => {
  const { connection, database } = await createVersion5Fixture();
  try {
    const failingDatabase = createFacade(connection, undefined, (sql, parameters) => {
      if (sql.includes('INSERT INTO schema_migrations') && parameters[0] === 6) {
        throw new Error('injected failure after migration 6 marker insert');
      }
    });
    await assert.rejects(initializeDatabase(failingDatabase), /injected failure after migration 6 marker insert/);
    assert.equal(connection.prepare('PRAGMA table_info(accounts)').all().some((column) => column.name === 'archived_at'), false);
    assert.equal(connection.prepare('SELECT COUNT(*) AS count FROM schema_migrations WHERE version = 6').get().count, 0);
    assert.equal(connection.prepare('SELECT COUNT(*) AS count FROM accounts WHERE id = ?').get('fixture-account').count, 1);
    assert.equal(connection.prepare('SELECT COUNT(*) AS count FROM transactions WHERE id = ?').get('fixture-transaction').count, 1);

    await initializeDatabase(database);
    assert.ok(connection.prepare('PRAGMA table_info(accounts)').all().some((column) => column.name === 'archived_at'));
    assert.equal(connection.prepare('SELECT COUNT(*) AS count FROM schema_migrations WHERE version = 6').get().count, 1);
  } finally {
    connection.close();
  }
});
