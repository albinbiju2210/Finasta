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
const { getAccountBalances } = require('../src/core/account-balances.ts');
const { createAccountTransfer } = require('../src/core/account-transfers.ts');
const {
  archiveAccount,
  getActiveAccounts,
  unarchiveAccount,
} = require('../src/core/account-management.ts');

function createDatabase(connection) {
  return {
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
}

function getBalance(accounts, accountId) {
  return accounts.find((account) => account.id === accountId)?.current_balance_paise;
}

test('archives zero and nonzero accounts without detaching history; blocks new activity and supports unarchive', async () => {
  const connection = new DatabaseSync(':memory:');
  const database = createDatabase(connection);
  try {
    await initializeDatabase(database);
    await database.execAsync(`
      INSERT INTO accounts (id, name, type, opening_balance_paise) VALUES
        ('zero-account', 'Zero', 'cash', 0),
        ('history-account', 'History', 'bank', 50000),
        ('other-account', 'Other', 'wallet', 0);
      INSERT INTO financial_commitments
        (id, name, commitment_type, amount_paise, frequency, start_date)
        VALUES ('commitment-1', 'Loan', 'emi', 2000, 'monthly', '2026-01-01');
      INSERT INTO transactions
        (id, account_id, type, amount_paise, description, occurred_at) VALUES
        ('linked-transaction', 'history-account', 'expense', 2000, 'Loan payment', '2026-04-01'),
        ('unlinked-transaction', 'history-account', 'expense', 500, 'Purchase', '2026-04-02');
      INSERT INTO commitment_payments
        (id, commitment_id, transaction_id, amount_paise, paid_at)
        VALUES ('payment-1', 'commitment-1', 'linked-transaction', 2000, '2026-04-01');
      INSERT INTO savings_goals (id, name, target_amount_paise, start_date)
        VALUES ('goal-1', 'Emergency', 250000, '2026-01-01');
      INSERT INTO savings_contributions
        (id, goal_id, account_id, amount_paise, contributed_at)
        VALUES ('contribution-1', 'goal-1', 'history-account', 900, '2026-04-03');
    `);
    await createAccountTransfer(database, {
      sourceAccountId: 'history-account',
      destinationAccountId: 'other-account',
      amountPaise: 10000,
      occurredAt: '2026-04-04',
      description: 'Existing transfer',
    });

    const beforeArchive = await getAccountBalances(database);
    assert.equal(getBalance(beforeArchive, 'zero-account'), 0);
    assert.equal(getBalance(beforeArchive, 'history-account'), 37500);
    await archiveAccount(database, 'zero-account');
    await archiveAccount(database, 'history-account');

    const archivedRows = await database.getAllAsync(
      'SELECT id, archived_at FROM accounts WHERE id IN (?, ?)',
      'zero-account',
      'history-account'
    );
    assert.equal(archivedRows.length, 2);
    for (const row of archivedRows) {
      assert.match(row.archived_at, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    }
    assert.deepEqual((await getActiveAccounts(database)).map((row) => row.id), ['other-account']);

    const afterArchive = await getAccountBalances(database);
    assert.equal(getBalance(afterArchive, 'zero-account'), getBalance(beforeArchive, 'zero-account'));
    assert.equal(getBalance(afterArchive, 'history-account'), getBalance(beforeArchive, 'history-account'));
    assert.equal(afterArchive.find((row) => row.id === 'history-account').archived_at !== null, true);

    assert.equal(connection.prepare('SELECT COUNT(*) AS count FROM transactions WHERE account_id = ?').get('history-account').count, 2);
    assert.equal(connection.prepare('SELECT transaction_id FROM commitment_payments WHERE id = ?').get('payment-1').transaction_id, 'linked-transaction');
    assert.equal(connection.prepare('SELECT account_id FROM savings_contributions WHERE id = ?').get('contribution-1').account_id, 'history-account');
    assert.equal(connection.prepare('SELECT COUNT(*) AS count FROM account_transfers WHERE source_account_id = ?').get('history-account').count, 1);

    assert.throws(
      () => connection.prepare(`INSERT INTO transactions
        (id, account_id, type, amount_paise, description, occurred_at)
        VALUES ('blocked-txn', 'history-account', 'expense', 100, 'Blocked', '2026-04-05')`).run(),
      /Archived accounts cannot receive new transactions/
    );
    assert.throws(
      () => connection.prepare(`INSERT INTO account_transfers
        (id, source_account_id, destination_account_id, amount_paise, occurred_at, description)
        VALUES ('blocked-transfer', 'history-account', 'other-account', 100, '2026-04-05', 'Blocked')`).run(),
      /Archived accounts cannot be used for new transfers/
    );
    assert.throws(
      () => connection.prepare(`INSERT INTO savings_contributions
        (id, goal_id, account_id, amount_paise, contributed_at)
        VALUES ('blocked-contribution', 'goal-1', 'history-account', 100, '2026-04-05')`).run(),
      /Archived accounts cannot be linked to new savings contributions/
    );
    assert.throws(
      () => connection.prepare(`INSERT INTO commitment_payments
        (id, commitment_id, transaction_id, amount_paise, paid_at)
        VALUES ('blocked-payment', 'commitment-1', 'unlinked-transaction', 500, '2026-04-05')`).run(),
      /Commitment payments cannot use archived accounts/
    );
    await assert.rejects(
      createAccountTransfer(database, {
        sourceAccountId: 'history-account',
        destinationAccountId: 'other-account',
        amountPaise: 100,
        occurredAt: '2026-04-05',
        description: 'Blocked in service',
      }),
      /Unarchive an account before creating a transfer/
    );

    // An ordinary edit to an existing transaction may retain its archived account.
    connection.prepare('UPDATE transactions SET account_id = account_id, description = ? WHERE id = ?')
      .run('Corrected description', 'unlinked-transaction');
    assert.throws(
      () => connection.prepare('DELETE FROM accounts WHERE id = ?').run('history-account'),
      /Accounts with financial history cannot be deleted/
    );
    await unarchiveAccount(database, 'history-account');
    await unarchiveAccount(database, 'zero-account');
    assert.deepEqual(
      (await getActiveAccounts(database)).map((row) => row.id).sort(),
      ['history-account', 'other-account', 'zero-account']
    );
    await database.runAsync(`INSERT INTO transactions
      (id, account_id, type, amount_paise, description, occurred_at)
      VALUES ('after-unarchive', 'history-account', 'expense', 700, 'New expense', '2026-04-06')`);
    await createAccountTransfer(database, {
      sourceAccountId: 'history-account',
      destinationAccountId: 'other-account',
      amountPaise: 200,
      occurredAt: '2026-04-06',
      description: 'After unarchive',
    });
    await database.runAsync(`INSERT INTO savings_contributions
      (id, goal_id, account_id, amount_paise, contributed_at)
      VALUES ('after-unarchive-contribution', 'goal-1', 'history-account', 100, '2026-04-06')`);
    await database.runAsync(`INSERT INTO commitment_payments
      (id, commitment_id, transaction_id, amount_paise, paid_at)
      VALUES ('after-unarchive-payment', 'commitment-1', 'after-unarchive', 700, '2026-04-06')`);
    assert.equal(connection.prepare('SELECT COUNT(*) AS count FROM account_transfers WHERE description = ?').get('After unarchive').count, 1);
    assert.equal(connection.prepare('SELECT account_id FROM savings_contributions WHERE id = ?').get('contribution-1').account_id, 'history-account');
    assert.equal(connection.prepare('PRAGMA foreign_key_check').all().length, 0);
  } finally {
    connection.close();
  }
});

test('account archive and unarchive are state-safe and preserve active selection', async () => {
  const connection = new DatabaseSync(':memory:');
  const database = createDatabase(connection);
  try {
    await initializeDatabase(database);
    await database.runAsync(`INSERT INTO accounts (id, name, type) VALUES ('cash', 'Cash', 'cash')`);
    await assert.rejects(archiveAccount(database, ''), /Account ID is required/);
    await archiveAccount(database, 'cash');
    await assert.rejects(archiveAccount(database, 'cash'), /Active account was not found/);
    assert.equal((await getActiveAccounts(database)).length, 0);
    await unarchiveAccount(database, 'cash');
    await assert.rejects(unarchiveAccount(database, 'cash'), /Archived account was not found/);
    assert.equal((await getActiveAccounts(database))[0].id, 'cash');
  } finally {
    connection.close();
  }
});
