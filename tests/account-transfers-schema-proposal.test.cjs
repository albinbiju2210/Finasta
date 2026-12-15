const assert = require('node:assert/strict');
const test = require('node:test');
const { DatabaseSync } = require('node:sqlite');

function createDatabase() {
  const connection = new DatabaseSync(':memory:');
  connection.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE accounts (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('cash', 'bank', 'wallet', 'credit')),
      opening_balance_paise INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE transactions (
      id TEXT PRIMARY KEY NOT NULL,
      account_id TEXT NOT NULL REFERENCES accounts(id),
      type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
      amount_paise INTEGER NOT NULL CHECK (amount_paise > 0)
    );
    CREATE TABLE account_transfers (
      id TEXT PRIMARY KEY NOT NULL,
      source_account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
      destination_account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
      amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
      occurred_at TEXT NOT NULL,
      description TEXT NOT NULL,
      notes TEXT,
      status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'voided')),
      voided_at TEXT,
      supersedes_transfer_id TEXT UNIQUE REFERENCES account_transfers(id) ON DELETE RESTRICT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CHECK (source_account_id <> destination_account_id),
      CHECK (
        (status = 'posted' AND voided_at IS NULL) OR
        (status = 'voided' AND voided_at IS NOT NULL)
      ),
      CHECK (supersedes_transfer_id IS NULL OR supersedes_transfer_id <> id)
    );
    CREATE INDEX idx_account_transfers_source_date
      ON account_transfers(source_account_id, occurred_at);
    CREATE INDEX idx_account_transfers_destination_date
      ON account_transfers(destination_account_id, occurred_at);
    CREATE INDEX idx_account_transfers_status_date
      ON account_transfers(status, occurred_at);
    CREATE TRIGGER account_transfers_credit_insert
    BEFORE INSERT ON account_transfers
    WHEN EXISTS (
      SELECT 1 FROM accounts
      WHERE id IN (NEW.source_account_id, NEW.destination_account_id)
        AND type = 'credit'
    )
    BEGIN
      SELECT RAISE(ABORT, 'Credit accounts cannot be used for transfers');
    END;
    CREATE TRIGGER account_transfers_credit_update
    BEFORE UPDATE OF source_account_id, destination_account_id
    ON account_transfers
    WHEN EXISTS (
      SELECT 1 FROM accounts
      WHERE id IN (NEW.source_account_id, NEW.destination_account_id)
        AND type = 'credit'
    )
    BEGIN
      SELECT RAISE(ABORT, 'Credit accounts cannot be used for transfers');
    END;
    CREATE TRIGGER account_transfers_replacement_insert
    BEFORE INSERT ON account_transfers
    WHEN NEW.supersedes_transfer_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM account_transfers
      WHERE id = NEW.supersedes_transfer_id AND status = 'voided'
    )
    BEGIN
      SELECT RAISE(ABORT, 'A replacement requires a voided transfer');
    END;
    CREATE TRIGGER account_transfers_immutable_details
    BEFORE UPDATE OF source_account_id, destination_account_id, amount_paise,
      occurred_at, description, notes, supersedes_transfer_id
    ON account_transfers
    BEGIN
      SELECT RAISE(ABORT, 'Void and replace transfers instead of editing history');
    END;
    CREATE TRIGGER account_transfers_void_once
    BEFORE UPDATE OF status, voided_at ON account_transfers
    WHEN OLD.status <> 'posted' OR NEW.status <> 'voided' OR NEW.voided_at IS NULL
    BEGIN
      SELECT RAISE(ABORT, 'A posted transfer can only be voided once');
    END;
    CREATE TRIGGER account_transfers_no_delete
    BEFORE DELETE ON account_transfers
    BEGIN
      SELECT RAISE(ABORT, 'Void transfers instead of deleting history');
    END;
    INSERT INTO accounts VALUES
      ('cash-a', 'Cash', 'cash', 10000),
      ('bank-b', 'Bank', 'bank', 1000),
      ('credit-c', 'Credit', 'credit', 0);
    INSERT INTO transactions VALUES ('income-1', 'cash-a', 'income', 500);
  `);
  return connection;
}

test('transfer rows change account positions without changing income or expense', () => {
  const database = createDatabase();
  try {
    database.prepare(`
      INSERT INTO account_transfers (
        id, source_account_id, destination_account_id, amount_paise,
        occurred_at, description
      ) VALUES (?, ?, ?, ?, ?, ?)
    `).run('transfer-1', 'cash-a', 'bank-b', 2000, '2026-06-01', 'Move to bank');

    const balances = database.prepare(`
      SELECT a.id,
        a.opening_balance_paise
        + COALESCE((
          SELECT SUM(CASE WHEN t.type = 'income' THEN t.amount_paise ELSE -t.amount_paise END)
          FROM transactions t WHERE t.account_id = a.id
        ), 0)
        + COALESCE((
          SELECT SUM(CASE WHEN x.destination_account_id = a.id THEN x.amount_paise ELSE -x.amount_paise END)
          FROM account_transfers x
          WHERE x.status = 'posted'
            AND (x.source_account_id = a.id OR x.destination_account_id = a.id)
        ), 0) AS balance_paise
      FROM accounts a ORDER BY a.id
    `).all();

    assert.deepEqual(balances.map((row) => ({ ...row })), [
      { id: 'bank-b', balance_paise: 3000 },
      { id: 'cash-a', balance_paise: 8500 },
      { id: 'credit-c', balance_paise: 0 },
    ]);
    assert.deepEqual(
      database.prepare('SELECT type, amount_paise FROM transactions').all().map((row) => ({ ...row })),
      [{ type: 'income', amount_paise: 500 }]
    );
  } finally {
    database.close();
  }
});

test('transfer constraints reject invalid accounts and preserve transfers by voiding', () => {
  const database = createDatabase();
  const insertTransfer = database.prepare(`
    INSERT INTO account_transfers (
      id, source_account_id, destination_account_id, amount_paise,
      occurred_at, description
    ) VALUES (?, ?, ?, ?, ?, ?)
  `);
  try {
    assert.throws(
      () => insertTransfer.run('same', 'cash-a', 'cash-a', 100, '2026-06-01', 'Invalid'),
      /CHECK constraint failed/
    );
    assert.throws(
      () => insertTransfer.run('zero', 'cash-a', 'bank-b', 0, '2026-06-01', 'Invalid'),
      /CHECK constraint failed/
    );
    assert.throws(
      () => insertTransfer.run('credit', 'cash-a', 'credit-c', 100, '2026-06-01', 'Invalid'),
      /Credit accounts cannot be used/
    );

    insertTransfer.run('original', 'cash-a', 'bank-b', 2000, '2026-06-01', 'Original');
    database.prepare(`
      UPDATE account_transfers SET status = 'voided', voided_at = '2026-06-02'
      WHERE id = 'original'
    `).run();
    database.prepare(`
      INSERT INTO account_transfers (
        id, source_account_id, destination_account_id, amount_paise,
        occurred_at, description, supersedes_transfer_id
      ) VALUES ('replacement', 'cash-a', 'bank-b', 2500, '2026-06-01', 'Corrected', 'original')
    `).run();
    database.prepare(`
      UPDATE account_transfers SET status = 'voided', voided_at = '2026-06-03'
      WHERE id = 'replacement'
    `).run();
    database.prepare(`
      INSERT INTO account_transfers (
        id, source_account_id, destination_account_id, amount_paise,
        occurred_at, description, supersedes_transfer_id
      ) VALUES ('replacement-2', 'cash-a', 'bank-b', 2500, '2026-06-01', 'Corrected again', 'replacement')
    `).run();
    assert.throws(
      () => database.prepare('DELETE FROM account_transfers WHERE id = ?').run('original'),
      /Void transfers instead of deleting/
    );
    assert.deepEqual(
      database.prepare('SELECT id, status FROM account_transfers ORDER BY id').all().map((row) => ({ ...row })),
      [
        { id: 'original', status: 'voided' },
        { id: 'replacement', status: 'voided' },
        { id: 'replacement-2', status: 'posted' },
      ]
    );
  } finally {
    database.close();
  }
});

test('correction transaction rolls back if a replacement conflicts', () => {
  const database = createDatabase();
  try {
    database.prepare(`
      INSERT INTO account_transfers (
        id, source_account_id, destination_account_id, amount_paise,
        occurred_at, description, status, voided_at
      ) VALUES ('original', 'cash-a', 'bank-b', 2000, '2026-06-01', 'Original',
        'voided', '2026-06-02')
    `).run();
    database.prepare(`
      INSERT INTO account_transfers (
        id, source_account_id, destination_account_id, amount_paise,
        occurred_at, description, status, voided_at, supersedes_transfer_id
      ) VALUES ('replacement', 'cash-a', 'bank-b', 2000, '2026-06-01', 'Corrected',
        'posted', NULL, 'original')
    `).run();

    database.exec('BEGIN IMMEDIATE');
    try {
      database.prepare(`
        UPDATE account_transfers SET status = 'voided', voided_at = '2026-06-03'
        WHERE id = 'replacement'
      `).run();
      database.prepare(`
        INSERT INTO account_transfers (
          id, source_account_id, destination_account_id, amount_paise,
          occurred_at, description, supersedes_transfer_id
        ) VALUES ('replacement-2', 'cash-a', 'bank-b', 3000, '2026-06-01', 'Duplicate correction', 'original')
      `).run();
      database.exec('COMMIT');
    } catch (error) {
      database.exec('ROLLBACK');
      assert.match(String(error), /UNIQUE constraint failed/);
    }

    assert.equal(
      database.prepare('SELECT status FROM account_transfers WHERE id = ?').get('replacement').status,
      'posted'
    );
  } finally {
    database.close();
  }
});
