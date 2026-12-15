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

const {
  createSavingsGoal,
  cancelSavingsGoal,
  listSavingsContributions,
  listSavingsGoals,
  recordSavingsContribution,
  setSavingsGoalPaused,
} = require('../src/core/savings-goals.ts');

function createTestDatabase() {
  const connection = new DatabaseSync(':memory:');
  connection.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE accounts (
      id TEXT PRIMARY KEY NOT NULL,
      balance_paise INTEGER NOT NULL
    );
    CREATE TABLE transactions (
      id TEXT PRIMARY KEY NOT NULL,
      amount_paise INTEGER NOT NULL
    );
    CREATE TABLE savings_goals (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      target_amount_paise INTEGER NOT NULL CHECK (target_amount_paise > 0),
      target_date TEXT,
      start_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE savings_contributions (
      id TEXT PRIMARY KEY NOT NULL,
      goal_id TEXT NOT NULL REFERENCES savings_goals(id) ON DELETE CASCADE,
      account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
      transaction_id TEXT REFERENCES transactions(id) ON DELETE SET NULL,
      amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
      contributed_at TEXT NOT NULL,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO accounts VALUES ('existing-account', 50000);
    INSERT INTO transactions VALUES ('existing-transaction', 1200);
  `);

  const database = {
    async getFirstAsync(sql, ...parameters) {
      return connection.prepare(sql).get(...parameters);
    },
    async getAllAsync(sql, ...parameters) {
      return connection.prepare(sql).all(...parameters);
    },
    async runAsync(sql, ...parameters) {
      return connection.prepare(sql).run(...parameters);
    },
    async withTransactionAsync(callback) {
      connection.exec('BEGIN IMMEDIATE');
      try {
        const result = await callback();
        connection.exec('COMMIT');
        return result;
      } catch (error) {
        connection.exec('ROLLBACK');
        throw error;
      }
    },
  };
  return { connection, database };
}

test('savings contributions track progress without affecting accounts or transactions', async () => {
  const { connection, database } = createTestDatabase();
  try {
    const goalId = await createSavingsGoal(database, {
      name: 'Emergency fund',
      targetAmountPaise: 10050,
      startDate: '2026-01-01',
      targetDate: '2026-12-31',
    });
    await recordSavingsContribution(database, {
      goalId,
      amountPaise: 10000,
      contributedAt: '2026-01-15',
    });
    await recordSavingsContribution(database, {
      goalId: (await createSavingsGoal(database, {
        name: 'Second goal',
        targetAmountPaise: 30000,
        startDate: '2026-01-01',
      })),
      amountPaise: 100,
      contributedAt: '2026-01-16',
    });
    await recordSavingsContribution(database, {
      goalId,
      amountPaise: 50,
      contributedAt: '2026-01-17',
    });

    const goals = await listSavingsGoals(database);
    const goal = goals.find((row) => row.id === goalId);
    assert.equal(goal.name, 'Emergency fund');
    assert.equal(goal.contributed_paise, 10050);
    assert.equal(goal.status, 'completed');
    await assert.rejects(cancelSavingsGoal(database, goalId), /Active or paused/);
    const history = await listSavingsContributions(database, goalId);
    assert.deepEqual(history.map((row) => row.contributed_at), ['2026-01-17', '2026-01-15']);

    const contribution = connection
      .prepare('SELECT account_id, transaction_id FROM savings_contributions WHERE goal_id = ?')
      .get(goalId);
    assert.equal(contribution.account_id, null);
    assert.equal(contribution.transaction_id, null);
    assert.equal(connection.prepare('SELECT balance_paise FROM accounts WHERE id = ?').get('existing-account').balance_paise, 50000);
    assert.equal(connection.prepare('SELECT amount_paise FROM transactions WHERE id = ?').get('existing-transaction').amount_paise, 1200);
  } finally {
    connection.close();
  }
});

test('paused goals reject contributions and can be resumed', async () => {
  const { connection, database } = createTestDatabase();
  try {
    const goalId = await createSavingsGoal(database, {
      name: 'Travel',
      targetAmountPaise: 250000,
      startDate: '2026-03-01',
    });
    await setSavingsGoalPaused(database, goalId, true);
    await assert.rejects(
      recordSavingsContribution(database, {
        goalId,
        amountPaise: 100,
        contributedAt: '2026-03-02',
      }),
      /Resume this goal/
    );
    await setSavingsGoalPaused(database, goalId, false);
    await recordSavingsContribution(database, {
      goalId,
      amountPaise: 100,
      contributedAt: '2026-03-03',
    });
    const [goal] = await listSavingsGoals(database);
    assert.equal(goal.status, 'active');
    assert.equal(goal.contributed_paise, 100);
  } finally {
    connection.close();
  }
});

test('cancelling a goal preserves contribution history and blocks later contributions', async () => {
  const { connection, database } = createTestDatabase();
  try {
    const goalId = await createSavingsGoal(database, {
      name: 'Cancelled trip',
      targetAmountPaise: 50000,
      startDate: '2026-05-01',
    });
    await recordSavingsContribution(database, {
      goalId,
      amountPaise: 12500,
      contributedAt: '2026-05-10',
      notes: 'Already set aside',
    });

    await cancelSavingsGoal(database, goalId);

    const [goal] = await listSavingsGoals(database);
    const contributions = await listSavingsContributions(database, goalId);
    assert.equal(goal.status, 'cancelled');
    assert.equal(goal.contributed_paise, 12500);
    assert.deepEqual(contributions.map((row) => row.amount_paise), [12500]);
    assert.equal(
      connection.prepare('SELECT balance_paise FROM accounts WHERE id = ?').get('existing-account').balance_paise,
      50000
    );
    assert.equal(
      connection.prepare('SELECT amount_paise FROM transactions WHERE id = ?').get('existing-transaction').amount_paise,
      1200
    );

    await assert.rejects(
      recordSavingsContribution(database, {
        goalId,
        amountPaise: 100,
        contributedAt: '2026-05-11',
      }),
      /Resume this goal/
    );
    await assert.rejects(cancelSavingsGoal(database, goalId), /Active or paused/);
  } finally {
    connection.close();
  }
});

test('savings goal inputs reject invalid amounts and dates', async () => {
  const { connection, database } = createTestDatabase();
  try {
    await assert.rejects(
      createSavingsGoal(database, {
        name: 'Invalid',
        targetAmountPaise: 0,
        startDate: '2026-01-01',
      }),
      /valid target amount/
    );
    await assert.rejects(
      createSavingsGoal(database, {
        name: 'Invalid date',
        targetAmountPaise: 5000,
        startDate: '2026-02-30',
      }),
      /valid start date/
    );
    assert.equal((await listSavingsGoals(database)).length, 0);
  } finally {
    connection.close();
  }
});

test('a failed goal completion update rolls back the inserted contribution', async () => {
  const { connection, database } = createTestDatabase();
  try {
    const goalId = await createSavingsGoal(database, {
      name: 'Buffer',
      targetAmountPaise: 1000,
      startDate: '2026-04-01',
    });
    connection.exec(`
      CREATE TRIGGER reject_goal_completion
      BEFORE UPDATE OF status ON savings_goals
      WHEN NEW.status = 'completed'
      BEGIN
        SELECT RAISE(ABORT, 'test completion failure');
      END;
    `);

    await assert.rejects(
      recordSavingsContribution(database, {
        goalId,
        amountPaise: 1000,
        contributedAt: '2026-04-02',
      }),
      /test completion failure/
    );
    assert.equal(
      connection.prepare('SELECT COUNT(*) AS count FROM savings_contributions WHERE goal_id = ?').get(goalId).count,
      0
    );
    assert.equal(
      connection.prepare('SELECT status FROM savings_goals WHERE id = ?').get(goalId).status,
      'active'
    );
  } finally {
    connection.close();
  }
});
