const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const typescript = require('typescript');

const { DatabaseSync } = require('node:sqlite');
require.extensions['.ts'] = (module, filename) => {
  const source = fs.readFileSync(filename, 'utf8');
  const { outputText } = typescript.transpileModule(source, {
    compilerOptions: { module: typescript.ModuleKind.CommonJS, target: typescript.ScriptTarget.ES2022 },
  });
  module._compile(outputText, filename);
};

const workflows = require('../src/core/budget-workflows.ts');
const { updateBudgetAllocation } = require('../src/core/budget-allocations.ts');

function fixture() {
  const connection = new DatabaseSync(':memory:');
  connection.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE budgets (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, period_type TEXT NOT NULL,
      start_date TEXT NOT NULL, end_date TEXT, is_recurring INTEGER NOT NULL,
      rollover_mode TEXT NOT NULL, is_active INTEGER NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE budget_allocations (
      id TEXT PRIMARY KEY, budget_id TEXT NOT NULL, parent_allocation_id TEXT,
      category_id TEXT, name TEXT NOT NULL, allocation_type TEXT NOT NULL,
      limit_paise INTEGER NOT NULL, priority INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE budget_periods (
      id TEXT PRIMARY KEY, budget_id TEXT NOT NULL, period_start TEXT NOT NULL,
      period_end TEXT NOT NULL, status TEXT NOT NULL, rollover_in_paise INTEGER DEFAULT 0,
      configuration_snapshot_json TEXT DEFAULT '{}', created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(budget_id, period_start)
    );
    CREATE TABLE budget_period_allocations (
      id TEXT PRIMARY KEY, budget_period_id TEXT NOT NULL, allocation_id TEXT,
      allocation_name_snapshot TEXT NOT NULL, category_id_snapshot TEXT,
      limit_paise INTEGER NOT NULL, rollover_in_paise INTEGER DEFAULT 0
    );
    CREATE TABLE transactions (
      id TEXT PRIMARY KEY, category_id TEXT, type TEXT NOT NULL,
      amount_paise INTEGER NOT NULL, occurred_at TEXT NOT NULL
    );
    CREATE TABLE financial_commitments (id TEXT PRIMARY KEY, commitment_type TEXT NOT NULL);
    CREATE TABLE commitment_payments (
      id TEXT PRIMARY KEY, commitment_id TEXT, transaction_id TEXT,
      interest_paid_paise INTEGER
    );
    CREATE TABLE commitment_payment_allocations (payment_id TEXT, interest_paid_paise INTEGER);
  `);
  const database = {
    async withTransactionAsync(callback) {
      connection.exec('BEGIN');
      try { await callback(); connection.exec('COMMIT'); }
      catch (error) { connection.exec('ROLLBACK'); throw error; }
    },
    async runAsync(sql, ...params) { return connection.prepare(sql).run(...params); },
    async getFirstAsync(sql, ...params) { return connection.prepare(sql).get(...params) ?? null; },
    async getAllAsync(sql, ...params) { return connection.prepare(sql).all(...params); },
  };
  return { connection, database };
}

test('period boundaries cover partial months, leap years, year boundaries, and custom dates', () => {
  assert.equal(workflows.getBudgetPeriodEnd('monthly', '2024-01-15'), '2024-01-31');
  assert.equal(workflows.getBudgetPeriodEnd('monthly', '2024-02-01'), '2024-02-29');
  assert.equal(workflows.getBudgetPeriodEnd('yearly', '2023-12-31'), '2024-12-30');
  assert.equal(workflows.getBudgetPeriodEnd('weekly', '2024-12-29'), '2025-01-04');
  assert.equal(workflows.getBudgetPeriodEnd('custom', '2024-03-30', '2024-04-02'), '2024-04-02');
  assert.throws(() => workflows.getBudgetPeriodEnd('custom', '2024-03-30', '2024-03-29'));
});

test('zero budgets, overspending, and rollover are computed in integer paise', () => {
  assert.equal(workflows.calculateBudgetRemaining(0, 0, 300), -300);
  assert.equal(workflows.getBudgetRollover('surplus', 1000, 0, 400), 600);
  assert.equal(workflows.getBudgetRollover('deficit', 1000, 0, 1200), -200);
  assert.equal(workflows.getBudgetRollover('both', 1000, -100, 1200), -300);
});

test('creation and catch-up advancement create partial and recurring monthly snapshots', async () => {
  const { connection, database } = fixture();
  try {
    const budgetId = await workflows.createBudget(database, {
      name: 'Monthly', periodType: 'monthly', startDate: '2024-01-15',
      totalLimitPaise: 10000, rolloverMode: 'surplus',
    });
    const created = connection.prepare('SELECT period_start, period_end FROM budget_periods').get();
    assert.equal(created.period_start, '2024-01-15');
    assert.equal(created.period_end, '2024-01-31');
    connection.prepare("INSERT INTO transactions VALUES ('jan-spend', 'food', 'expense', 4000, '2024-01-20')").run();
    assert.equal(await workflows.advanceBudgetPeriodsThrough(database, budgetId, '2024-03-05'), 2);
    const periods = await workflows.listBudgetPeriods(database, budgetId);
    assert.deepEqual(periods.map(({ period_start, period_end, status }) => [period_start, period_end, status]), [
      ['2024-03-01', '2024-03-31', 'active'],
      ['2024-02-01', '2024-02-29', 'closed'],
      ['2024-01-15', '2024-01-31', 'closed'],
    ]);
    const february = periods.find((period) => period.period_start === '2024-02-01');
    const februarySummary = await workflows.getBudgetPeriodSummary(database, february.id);
    assert.equal(februarySummary.overallRolloverInPaise, 6000);
  } finally { connection.close(); }
});

test('custom recurring periods repeat their configured duration', async () => {
  const { connection, database } = fixture();
  try {
    const budgetId = await workflows.createBudget(database, {
      name: 'Ten-day cycle', periodType: 'custom', startDate: '2024-04-01',
      customEndDate: '2024-04-10', totalLimitPaise: 1000, isRecurring: true,
    });
    assert.equal(await workflows.advanceBudgetPeriodsThrough(database, budgetId, '2024-04-22'), 2);
    const periods = await workflows.listBudgetPeriods(database, budgetId);
    assert.deepEqual(periods.map(({ period_start, period_end }) => [period_start, period_end]), [
      ['2024-04-21', '2024-04-30'],
      ['2024-04-11', '2024-04-20'],
      ['2024-04-01', '2024-04-10'],
    ]);
  } finally { connection.close(); }
});

test('spending excludes income and counts EMI interest once without principal', async () => {
  const { connection, database } = fixture();
  try {
    const budgetId = await workflows.createBudget(database, {
      name: 'Expense', periodType: 'custom', startDate: '2024-01-01',
      customEndDate: '2024-01-31', totalLimitPaise: 5000,
    });
    const periodId = connection.prepare('SELECT id FROM budget_periods').get().id;
    connection.exec(`
      INSERT INTO transactions VALUES ('normal', 'food', 'expense', 1000, '2024-01-10');
      INSERT INTO transactions VALUES ('emi', 'loan', 'expense', 10000, '2024-01-11');
      INSERT INTO transactions VALUES ('income', NULL, 'income', 50000, '2024-01-12');
      INSERT INTO financial_commitments VALUES ('loan-commitment', 'emi');
      INSERT INTO commitment_payments VALUES ('payment', 'loan-commitment', 'emi', 400);
      INSERT INTO commitment_payment_allocations VALUES ('payment', 400);
    `);
    const summary = await workflows.getBudgetPeriodSummary(database, periodId);
    assert.equal(summary.overallSpentPaise, 1800);
    assert.equal(summary.overallRemainingPaise, 3200);
    assert.equal(summary.categorySpending.get('food'), 1000);
    assert.equal(summary.categorySpending.get('loan'), 800);
    assert.equal(budgetId.length > 0, true);
  } finally { connection.close(); }
});

test('current definition edits do not rewrite closed historical snapshots', async () => {
  const { connection, database } = fixture();
  try {
    const budgetId = await workflows.createBudget(database, {
      name: 'History', periodType: 'monthly', startDate: '2024-01-01',
      totalLimitPaise: 10000,
    });
    const originalPeriod = connection.prepare('SELECT id FROM budget_periods').get().id;
    await workflows.advanceBudgetPeriodsThrough(database, budgetId, '2024-02-01');
    const activePeriod = connection.prepare("SELECT id FROM budget_periods WHERE status = 'active'").get().id;
    const allocationId = connection.prepare("SELECT id FROM budget_allocations WHERE allocation_type = 'overall'").get().id;
    await workflows.updateBudgetDefinition(database, {
      budgetId, name: 'Renamed', totalLimitPaise: 20000, rolloverMode: 'both',
    });
    const oldLimit = connection.prepare('SELECT limit_paise FROM budget_period_allocations WHERE budget_period_id = ?').get(originalPeriod).limit_paise;
    const newLimit = connection.prepare('SELECT limit_paise FROM budget_period_allocations WHERE budget_period_id = ? AND allocation_id = ?').get(activePeriod, allocationId).limit_paise;
    assert.equal(oldLimit, 10000);
    assert.equal(newLimit, 20000);
    await workflows.setBudgetArchived(database, budgetId, true);
    assert.equal(connection.prepare('SELECT is_active FROM budgets WHERE id = ?').get(budgetId).is_active, 0);
    await workflows.setBudgetArchived(database, budgetId, false);
    assert.equal(connection.prepare('SELECT is_active FROM budgets WHERE id = ?').get(budgetId).is_active, 1);
  } finally { connection.close(); }
});

test('allocation edits preserve closed snapshots and zero allocations are valid', async () => {
  const { connection, database } = fixture();
  try {
    const budgetId = await workflows.createBudget(database, {
      name: 'Category', periodType: 'monthly', startDate: '2024-01-01',
      totalLimitPaise: 10000,
    });
    const oldPeriod = connection.prepare('SELECT id FROM budget_periods').get().id;
    await database.runAsync(`INSERT INTO budget_allocations (id, budget_id, parent_allocation_id, category_id, name, allocation_type, limit_paise) VALUES ('food-allocation', ?, (SELECT id FROM budget_allocations WHERE allocation_type = 'overall'), 'food', 'Food', 'category', 1000)`, budgetId);
    await database.runAsync(`INSERT INTO budget_period_allocations (id, budget_period_id, allocation_id, allocation_name_snapshot, category_id_snapshot, limit_paise) VALUES ('food-snapshot', ?, 'food-allocation', 'Food', 'food', 1000)`, oldPeriod);
    await workflows.advanceBudgetPeriodsThrough(database, budgetId, '2024-02-01');
    const activePeriodId = connection.prepare("SELECT id FROM budget_periods WHERE status = 'active'").get().id;
    await updateBudgetAllocation(database, {
      budgetId, allocationId: 'food-allocation', activePeriodId,
      categoryId: 'food', categoryName: 'Food', limitPaise: 0,
    });
    assert.equal(connection.prepare('SELECT limit_paise FROM budget_period_allocations WHERE id = ?').get('food-snapshot').limit_paise, 1000);
    assert.equal(connection.prepare('SELECT limit_paise FROM budget_period_allocations WHERE budget_period_id = ? AND allocation_id = ?').get(activePeriodId, 'food-allocation').limit_paise, 0);
  } finally { connection.close(); }
});
