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

const { getDashboardHighlights, getLoanAnalyticsSummary, getMonthlyFinanceOverview } = require('../src/core/financial-analytics.ts');
const { createBudget } = require('../src/core/budget-workflows.ts');

function fixture() {
  const connection = new DatabaseSync(':memory:');
  connection.exec(`
    CREATE TABLE accounts (id TEXT PRIMARY KEY, type TEXT NOT NULL);
    CREATE TABLE categories (id TEXT PRIMARY KEY, name TEXT);
    CREATE TABLE transactions (id TEXT PRIMARY KEY, account_id TEXT, category_id TEXT, type TEXT, amount_paise INTEGER, occurred_at TEXT);
    CREATE TABLE financial_commitments (id TEXT PRIMARY KEY, name TEXT, commitment_type TEXT, amount_paise INTEGER, next_due_date TEXT, is_active INTEGER, configuration_json TEXT DEFAULT '{}', created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE commitment_payments (id TEXT PRIMARY KEY, commitment_id TEXT, transaction_id TEXT, interest_paid_paise INTEGER);
    CREATE TABLE commitment_payment_allocations (id TEXT, payment_id TEXT, interest_paid_paise INTEGER, principal_paid_paise INTEGER);
    CREATE TABLE budgets (id TEXT PRIMARY KEY, name TEXT, period_type TEXT, start_date TEXT, end_date TEXT, is_recurring INTEGER, rollover_mode TEXT, is_active INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE budget_allocations (id TEXT PRIMARY KEY, budget_id TEXT, parent_allocation_id TEXT, category_id TEXT, name TEXT, allocation_type TEXT, limit_paise INTEGER, priority INTEGER DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE budget_periods (id TEXT PRIMARY KEY, budget_id TEXT, period_start TEXT, period_end TEXT, status TEXT, rollover_in_paise INTEGER DEFAULT 0, configuration_snapshot_json TEXT DEFAULT '{}', created_at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(budget_id, period_start));
    CREATE TABLE budget_period_allocations (id TEXT PRIMARY KEY, budget_period_id TEXT, allocation_id TEXT, allocation_name_snapshot TEXT, category_id_snapshot TEXT, limit_paise INTEGER, rollover_in_paise INTEGER DEFAULT 0);
    CREATE TABLE savings_goals (id TEXT PRIMARY KEY, name TEXT, target_amount_paise INTEGER, status TEXT, priority INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE savings_contributions (id TEXT PRIMARY KEY, goal_id TEXT, amount_paise INTEGER);
    INSERT INTO accounts VALUES ('bank', 'bank'), ('credit', 'credit');
    INSERT INTO categories VALUES ('salary', 'Salary'), ('food', 'Food'), ('loan', 'Loan');
    INSERT INTO financial_commitments (id, name, commitment_type, amount_paise, next_due_date, is_active, configuration_json)
      VALUES ('emi-loan', 'Loan', 'emi', 100000, '2025-01-20', 1, '{"loan":{"outstandingPrincipalPaise":750000}}'),
             ('rent', 'Rent', 'other', 200000, '2025-01-09', 1, '{}');
    INSERT INTO transactions VALUES
      ('income', 'bank', 'salary', 'income', 500000, '2025-01-05T12:00:00'),
      ('credit-income', 'credit', 'salary', 'income', 800000, '2025-01-06T12:00:00'),
      ('food', 'bank', 'food', 'expense', 100000, '2025-01-07T12:00:00'),
      ('emi-expense', 'bank', 'loan', 'expense', 1000000, '2025-01-08T12:00:00'),
      ('rent-expense', 'bank', 'food', 'expense', 200000, '2025-01-09T12:00:00'),
      ('credit-expense', 'credit', 'food', 'expense', 300000, '2025-01-10T12:00:00');
    INSERT INTO commitment_payments VALUES ('emi-payment', 'emi-loan', 'emi-expense', 40000);
    INSERT INTO commitment_payment_allocations VALUES ('manual', 'emi-payment', 30000, 50000);
    INSERT INTO commitment_payments VALUES ('rent-payment', 'rent', 'rent-expense', 0);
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

test('monthly analytics exclude credit borrowing and EMI principal but retain ordinary expenses', async () => {
  const { connection, database } = fixture();
  try {
    const result = await getMonthlyFinanceOverview(database, '2025-01-01', '2025-01-31');
    assert.equal(result.incomePaise, 500000);
    assert.equal(result.expensesPaise, 100000 + 70000 + 200000 + 300000);
    assert.equal(result.netPaise, 500000 - 670000);
    assert.equal(result.expenseByCategory.find((row) => row.categoryId === 'loan').amountPaise, 70000);
  } finally { connection.close(); }
});

test('analytics refuses duplicate commitment payment links instead of multiplying ledger expenses', async () => {
  const { connection, database } = fixture();
  try {
    connection.prepare('INSERT INTO commitment_payments VALUES (?, ?, ?, ?)').run('duplicate', 'emi-loan', 'emi-expense', 100);
    await assert.rejects(getMonthlyFinanceOverview(database, '2025-01-01', '2025-01-31'), /multiple linked commitment payments/);
  } finally { connection.close(); }
});

test('empty periods return zero totals and exact date bounds include same-day records', async () => {
  const { connection, database } = fixture();
  try {
    const oneDay = await getMonthlyFinanceOverview(database, '2025-01-05', '2025-01-05');
    assert.equal(oneDay.incomePaise, 500000);
    assert.equal(oneDay.expensesPaise, 0);
    connection.exec('DELETE FROM transactions; DELETE FROM commitment_payments; DELETE FROM commitment_payment_allocations;');
    const empty = await getMonthlyFinanceOverview(database, '2025-01-01', '2025-01-31');
    assert.deepEqual(empty, { incomePaise: 0, expensesPaise: 0, netPaise: 0, expenseByCategory: [] });
  } finally { connection.close(); }
});

test('dashboard highlights use budget accounting and separate upcoming commitments from savings movements', async () => {
  const { connection, database } = fixture();
  try {
    await createBudget(database, {
      name: 'January budget', periodType: 'monthly', startDate: '2025-01-01',
      totalLimitPaise: 1000000,
    });
    connection.exec(`
      INSERT INTO savings_goals (id, name, target_amount_paise, status, priority)
        VALUES ('goal', 'Holiday', 100000, 'active', 1);
      INSERT INTO savings_contributions VALUES ('saving', 'goal', 25000);
    `);
    const highlights = await getDashboardHighlights(database, '2025-01-15', '2025-02-14');
    assert.equal(highlights.budgets[0].spentPaise, 670000);
    assert.equal(highlights.budgets[0].remainingPaise, 330000);
    assert.equal(highlights.commitments.length, 1);
    assert.equal(highlights.commitments[0].name, 'Loan');
    assert.equal(highlights.commitments[0].amountPaise, 100000);
    assert.equal(highlights.savingsGoals[0].savedPaise, 25000);
  } finally { connection.close(); }
});

test('loan analytics separately totals outstanding principal and paid interest', async () => {
  const { connection, database } = fixture();
  try {
    const summary = await getLoanAnalyticsSummary(database);
    assert.equal(summary.outstandingPrincipalPaise, 750000);
    assert.equal(summary.interestPaidPaise, 70000);
  } finally { connection.close(); }
});
