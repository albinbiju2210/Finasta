const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const ts = require('typescript');
const { DatabaseSync } = require('node:sqlite');
require.extensions['.ts'] = (module, filename) => {
  module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, filename);
};

const { initializeDatabase } = require('../src/core/database/index.ts');
const { getDashboardHighlights } = require('../src/core/financial-analytics.ts');
const { createBudget, advanceBudgetPeriodsThrough } = require('../src/core/budget-workflows.ts');
const { createAccountTransfer } = require('../src/core/account-transfers.ts');
const { saveEntry } = require('../src/components/transaction-model.ts');

async function fixture(t) {
  const con = new DatabaseSync(':memory:');
  t.after(() => con.close());
  const db = {
    execAsync: async sql => con.exec(sql),
    runAsync: async (sql, ...args) => con.prepare(sql).run(...args),
    getAllAsync: async (sql, ...args) => con.prepare(sql).all(...args),
    getFirstAsync: async (sql, ...args) => con.prepare(sql).get(...args) ?? null,
    async withTransactionAsync(fn) {
      con.exec('BEGIN');
      try { await fn(); con.exec('COMMIT'); }
      catch (error) { con.exec('ROLLBACK'); throw error; }
    },
  };
  await initializeDatabase(db);
  con.exec("INSERT INTO accounts(id,name,type) VALUES ('a','A','cash'),('b','B','bank'),('c','C','credit')");
  return db;
}


const { cashReport, snapshot, budgetReport, timeline, csv, percent, ranges, presets } = require('../src/components/analytics-model.ts');
const { getMonthlyFinanceOverview } = require('../src/core/financial-analytics.ts');
const { createSavingsGoal, recordSavingsContribution } = require('../src/core/savings-goals.ts');
const { getIncomeReport, createIncomeTarget } = require('../src/core/income-reporting.ts');
const { createCommitment, details, reviewPayment } = require('../src/components/commitment-model.ts');

const today = '2090-01-31';
const report = (db, label = 'This month') => cashReport(db, { label }, today);
const insert = (db, id, type, amount, date, account = 'a', category = null) =>
  db.runAsync(`INSERT INTO transactions(id,type,amount_paise,occurred_at,account_id,category_id,description)
    VALUES (?,?,?,?,?,?,'Legacy')`, id, type, amount, date, account, category);

test('empty reports, zero charts, credit balances and date boundaries', async t => {
  const db = await fixture(t);
  await db.execAsync('PRAGMA query_only=ON');
  for (const label of presets.slice(0, -1)) {
    const r = await report(db, label);
    assert.deepEqual(r.current.total, { income: 0, expense: 0, net: 0 });
    assert.ok(timeline(r.span, r.daily, r.current.series).every(p => p.net === 0));
  }
  const data = await snapshot(db, today);
  assert.equal(data.accounts.find(a => a.id === 'c').current_balance_paise, null);
  assert.equal(data.positive, 0);
  assert.equal(percent(0, 0), '—');
  assert.equal(percent(1, 1000000), '<0.1%');
  assert.equal(ranges({ label: 'This month' }, '2024-03-31').previous.to, '2024-02-29');
  assert.equal(ranges({ label: 'This year' }, '2024-02-29').previous.to, '2023-02-28');
  assert.throws(() => ranges({ label: 'Custom range', from: '2025-02-30', to: today }, today));
});

test('Home, legacy, category counts, account distribution, transfers, historical and custom ranges', async t => {
  const db = await fixture(t);
  await insert(db, 'x', 'income', 10000, '2090-01-01');
  await insert(db, 'y', 'income', 1, today + 'T23:59:59');
  await insert(db, 'z', 'income', 900, today, 'c');
  await insert(db, 'w', 'expense', 300, today, 'c', 'cat_food');
  await insert(db, 'v', 'expense', 400, '2089-12-30');
  await createAccountTransfer(db, { sourceAccountId: 'a', destinationAccountId: 'b', amountPaise: 1000,
    occurredAt: today, description: 'Move' });
  await db.execAsync('PRAGMA query_only=ON');
  const r = await report(db);
  assert.deepEqual(r.current.total, { income: 10001, expense: 300, net: 9701 });
  assert.equal(r.current.total.net, (await getMonthlyFinanceOverview(db, '2090-01-01', today)).netPaise);
  assert.equal(r.prior.total.expense, 400);
  assert.equal(r.current.groups.income.get(null).count, 2);
  assert.equal(r.current.groups.expense.get('cat_food').amount, 300);
  assert.equal(r.current.byAccount.get('c').get(today).income, 0);
  const s = await snapshot(db, today);
  assert.equal(s.positive, 9601);
  assert.equal(s.accounts.find(a => a.id === 'b').current_balance_paise, 1000);
  const one = await cashReport(db, { label: 'Custom range', from: today, to: today }, today);
  assert.equal(one.current.total.net, -299);
  const six = await report(db, 'Last six months');
  assert.equal(timeline(six.span, six.daily, six.current.series)[1].net, -400);
  assert.equal((await report(db, 'All history')).current.total.net, 9301);
});

test('budget rollover and closed snapshots are read-only, tracked savings stay outside accounts', async t => {
  const db = await fixture(t);
  const id = await createBudget(db, { name: 'Plan', periodType: 'monthly', startDate: '2090-01-01',
    totalLimitPaise: 10000, rolloverMode: 'surplus', isRecurring: true });
  await saveEntry(db, { accountId: 'a', categoryId: 'cat_food', type: 'expense', amountPaise: 9000,
    description: 'Lunch', occurredAt: '2090-01-04T12:00:00' });
  await advanceBudgetPeriodsThrough(db, id, '2090-02-01');
  const goalId = await createSavingsGoal(db, { name: 'Test', targetAmountPaise: 500, startDate: '2090-01-01' });
  await recordSavingsContribution(db, { goalId, amountPaise: 123, contributedAt: today });
  const home = await getDashboardHighlights(db, '2090-02-01', '2090-03-01');
  const saved = () => db.getAllAsync('SELECT * FROM budget_period_allocations ORDER BY rowid');
  const before = await saved();
  await db.execAsync('PRAGMA query_only=ON');
  const s = await snapshot(db, '2090-05-01');
  assert.equal(s.budget.selected.overallRolloverInPaise, 1000);
  assert.equal(s.budget.selected.overallRemainingPaise, home.budgets[0].remainingPaise);
  const closed = await budgetReport(db, id, s.budget.previous.period.id);
  assert.equal(closed.selected.status, 'Near limit');
  assert.equal(closed.selected.percent, '90%');
  assert.equal(s.savings.saved, 123);
  assert.equal(s.savings.remaining, 377);
  assert.equal(s.balance, -9000);
  assert.equal((await report(db)).current.total.expense, 9000);
  assert.deepEqual(await saved(), before);
});

test('EMI principal, interest and due dates reconcile with Home and commitments', async t => {
  const db = await fixture(t);
  const id = await createCommitment(db, { name: 'Vehicle', provider: '', notes: '', kind: 'emi', frequency: 'monthly',
    start: '2090-01-01', due: today, end: '', tracked: true, amount: '510',
    principal: '1000', months: '2', rate: '12', method: 'flat' });
  await reviewPayment(await details(db, id), { amount: '510', date: today, accountId: 'a', categoryId: 'cat_food',
    override: '', notes: 'Test' }).save(db);
  const s = await snapshot(db, today);
  assert.equal(s.principal, 50000);
  assert.equal(s.repayments, 51000);
  assert.equal(s.commitments.analytics.outstandingPrincipalPaise, 50000);
  assert.equal(s.commitments.analytics.interestPaidPaise, 1000);
  assert.equal(s.commitments.monthly, 51000);
  assert.equal(s.commitments.upcoming[0].next_due_date, '2090-02-28');
  assert.equal((await report(db)).current.total.expense, 1000);
});

test('plan forecasts, target comparison, irregular and inactive rules reconcile with reporting', async t => {
  const db = await fixture(t);
  await db.execAsync(`INSERT INTO income_plans(id,name,income_type,expected_amount_paise,frequency,start_date,is_active) VALUES
    ('a','Salary','salary',10000,'monthly','2089-12-31',1),
    ('b','Other','other',555,'irregular','2089-12-01',1),
    ('c','Old','other',123,'daily','2089-12-01',0)`);
  await createIncomeTarget(db, { name: 'Month', targetAmountPaise: 8900, periodType: 'monthly', startDate: '2089-12-01' });
  await insert(db, 'i', 'income', 5000, today);
  await insert(db, 'j', 'income', 3000, '2089-12-31');
  const r = await report(db);
  assert.equal(r.plans.items.length, 2);
  assert.equal(r.plans.total, 10000);
  assert.equal(r.plans.total, (await getIncomeReport(db, r.span.from, today)).expectedPaise);
  assert.equal(r.targets[0].actualAmountPaise, 5000);
  assert.equal(r.priorTargets[0].actualAmountPaise, 3000);
});

test('large histories aggregate before rendering, both CSVs respect range and escape formulas', async t => {
  const db = await fixture(t);
  await db.execAsync(`UPDATE categories SET name='=1+1,"demo"' WHERE id='cat_food';
    WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n<12000)
    INSERT INTO transactions(id,type,amount_paise,occurred_at,account_id,category_id,description)
    SELECT 't'||n,'expense',2,'2090-01-10','a','cat_food','Test' FROM seq`);
  await insert(db, 'prior', 'income', 999, '2089-12-30');
  const r = await report(db);
  assert.equal(r.current.series.size, 1);
  assert.equal(r.current.groups.expense.get('cat_food').count, 12000);
  assert.ok(csv(r, false).includes('"2090-01-01","2090-01-31","Total",0,24000,-24000'));
  assert.ok(csv(r, true).includes(`"'=1+1,""demo""",12000,24000`));
  assert.ok(!csv(r, true).includes('999'));
});
