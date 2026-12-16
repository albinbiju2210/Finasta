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

const { createIncomeTarget, getIncomeReport, getIncomeTargetProgress } = require('../src/core/income-reporting.ts');

function fixture() {
  const connection = new DatabaseSync(':memory:');
  connection.exec(`
    CREATE TABLE accounts (id TEXT PRIMARY KEY, name TEXT, type TEXT, archived_at TEXT);
    CREATE TABLE categories (id TEXT PRIMARY KEY, name TEXT);
    CREATE TABLE transactions (id TEXT PRIMARY KEY, account_id TEXT, category_id TEXT, type TEXT, amount_paise INTEGER, occurred_at TEXT);
    CREATE TABLE income_plans (id TEXT PRIMARY KEY, name TEXT, expected_amount_paise INTEGER, frequency TEXT, start_date TEXT, end_date TEXT, is_active INTEGER);
    CREATE TABLE income_targets (id TEXT PRIMARY KEY, name TEXT, target_amount_paise INTEGER, period_type TEXT, start_date TEXT, end_date TEXT, is_active INTEGER DEFAULT 1, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    INSERT INTO accounts VALUES ('bank', 'Bank', 'bank', NULL), ('credit', 'Credit', 'credit', NULL), ('archived', 'Old account', 'bank', '2024-01-01 00:00:00');
    INSERT INTO categories VALUES ('salary', 'Salary'), ('bonus', 'Bonus');
    INSERT INTO transactions VALUES
      ('jan-income', 'bank', 'salary', 'income', 120000, '2025-01-31T09:00:00'),
      ('feb-income', 'archived', 'bonus', 'income', 50000, '2025-02-10T09:00:00'),
      ('credit-income', 'credit', 'salary', 'income', 900000, '2025-02-12T09:00:00'),
      ('expense', 'bank', 'salary', 'expense', 7000, '2025-02-13T09:00:00');
    INSERT INTO income_plans VALUES
      ('monthly-plan', 'Salary forecast', 100000, 'monthly', '2025-01-31', NULL, 1),
      ('irregular-plan', 'Freelance forecast', 50000, 'irregular', '2025-01-01', NULL, 1),
      ('daily-plan', 'Daily income', 100, 'daily', '2025-01-01', NULL, 1),
      ('weekly-plan', 'Weekly income', 50, 'weekly', '2025-01-01', NULL, 1),
      ('yearly-plan', 'Annual income', 7000, 'yearly', '2025-01-15', NULL, 1);
    INSERT INTO income_targets (id, name, target_amount_paise, period_type, start_date, end_date)
      VALUES ('monthly-target', 'Monthly target', 200000, 'monthly', '2025-01-01', NULL);
  `);
  const database = {
    async runAsync(sql, ...params) { return connection.prepare(sql).run(...params); },
    async getFirstAsync(sql, ...params) { return connection.prepare(sql).get(...params) ?? null; },
    async getAllAsync(sql, ...params) { return connection.prepare(sql).all(...params); },
  };
  return { connection, database };
}

test('monthly actual and forecast reports exclude credit borrowing and expenses, retain archived history', async () => {
  const { connection, database } = fixture();
  try {
    const report = await getIncomeReport(database, '2025-01-01', '2025-02-28');
    assert.equal(report.actualPaise, 170000);
    assert.equal(report.expectedPaise, 213350);
    assert.deepEqual(report.months.map((row) => [row.month, row.actualPaise, row.expectedPaise]), [
      ['2025-01', 120000, 110350],
      ['2025-02', 50000, 103000],
    ]);
    assert.equal(report.byCategory.find((row) => row.categoryName === 'Bonus').amountPaise, 50000);
    assert.equal(connection.prepare("SELECT amount_paise FROM transactions WHERE id = 'credit-income'").get().amount_paise, 900000);
  } finally { connection.close(); }
});

test('income target progress uses its calendar window and excludes credit account receipts', async () => {
  const { connection, database } = fixture();
  try {
    const [progress] = await getIncomeTargetProgress(database, '2025-02-15');
    assert.equal(progress.startDate, '2025-02-01');
    assert.equal(progress.endDate, '2025-02-28');
    assert.equal(progress.actualAmountPaise, 50000);
    assert.equal(progress.targetAmountPaise, 200000);
  } finally { connection.close(); }
});

test('income target creation validates dates and positive target amounts', async () => {
  const { connection, database } = fixture();
  try {
    const id = await createIncomeTarget(database, {
      name: 'Quarterly commission', targetAmountPaise: 300000,
      periodType: 'custom', startDate: '2025-03-01', endDate: '2025-05-31',
    });
    assert.equal(connection.prepare('SELECT name FROM income_targets WHERE id = ?').get(id).name, 'Quarterly commission');
    await assert.rejects(createIncomeTarget(database, {
      name: 'Invalid', targetAmountPaise: 0,
      periodType: 'monthly', startDate: '2025-03-01',
    }));
  } finally { connection.close(); }
});

test('annual plans anchored on leap day occur on February 28 in non-leap years', async () => {
  const { connection, database } = fixture();
  try {
    await database.runAsync(
      `INSERT INTO income_plans VALUES (?, ?, ?, ?, ?, ?, ?)`,
      'leap-plan', 'Leap day income', 800, 'yearly', '2024-02-29', null, 1
    );
    const report = await getIncomeReport(database, '2025-02-28', '2025-02-28');
    assert.equal(report.months[0].expectedPaise, 100900);
  } finally { connection.close(); }
});

test('weekly target windows align to Monday and clip to the configured start date', async () => {
  const { connection, database } = fixture();
  try {
    await createIncomeTarget(database, {
      name: 'Weekly target', targetAmountPaise: 10000,
      periodType: 'weekly', startDate: '2025-02-12',
    });
    const progress = (await getIncomeTargetProgress(database, '2025-02-15')).find((item) => item.name === 'Weekly target');
    assert.ok(progress);
    assert.equal(progress.startDate, '2025-02-12');
    assert.equal(progress.endDate, '2025-02-16');
  } finally { connection.close(); }
});

test('actual historical receipts stay transaction-based when an income plan is deactivated', async () => {
  const { connection, database } = fixture();
  try {
    const before = await getIncomeReport(database, '2025-01-01', '2025-01-31');
    await database.runAsync("UPDATE income_plans SET is_active = 0 WHERE id = 'monthly-plan'");
    const after = await getIncomeReport(database, '2025-01-01', '2025-01-31');
    assert.equal(after.actualPaise, before.actualPaise);
    assert.notEqual(after.expectedPaise, before.expectedPaise);
  } finally { connection.close(); }
});

test('reporting rejects invalid or excessive date ranges', async () => {
  const { connection, database } = fixture();
  try {
    await assert.rejects(getIncomeReport(database, '2025-02-30', '2025-03-01'), /valid income reporting date range/);
    await assert.rejects(getIncomeReport(database, '2025-01-01', '2036-01-01'), /cannot exceed 120 months/);
  } finally { connection.close(); }
});
