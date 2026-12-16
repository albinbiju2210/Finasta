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
const { createBudget, addBudgetDays, setBudgetArchived, advanceBudgetPeriodsThrough } = require('../src/core/budget-workflows.ts');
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

const { budgetData, catalog, budgetAmount, related, saveAllocation, summaryFor, usage, removeAllocation } =
  require('../src/components/budget-model.ts');

test('budget display handles exact paise and non-positive available limits', () => {
  assert.equal(budgetAmount('0.00'), 0);
  assert.equal(budgetAmount('128.07'), 12807);
  for (const input of ['', '-2', '1.234', '1e2']) assert.equal(budgetAmount(input), null);
  assert.equal(usage(10000, 1000, 8800).status, 'Near limit');
  assert.equal(usage(10000, 0, 11000).percent, '110%');
  assert.equal(usage(0, 0, 0).percent, '—');
  assert.equal(usage(100, -200, 0).status, 'Over budget');
});

test('category validation, edits and dashboard spending reconcile with transactions and exclude transfers', async t => {
  const db = await fixture(t);
  assert.deepEqual(await catalog(db), []);
  const id = await createBudget(db, { name: 'Plan', periodType: 'monthly', startDate: '2090-01-01', totalLimitPaise: 20000 });
  const plan = await budgetData(db, (await catalog(db))[0], '2090-01-15');
  const pid = plan.periods[0].id;
  await saveAllocation(db, id, pid, 'cat_food', 10100);
  await assert.rejects(saveAllocation(db, id, pid, 'cat_food', 20), /already/);
  await assert.rejects(saveAllocation(db, id, pid, 'cat_salary', 100), /expense/);
  await assert.rejects(saveAllocation(db, id, pid, 'cat_transport', 9901), /exceeds/);
  const input = { accountId: 'a', categoryId: 'cat_food', type: 'expense', amountPaise: 9000,
    description: 'Lunch', occurredAt: '2090-01-04T12:00:00' };
  await saveEntry(db, input);
  await createAccountTransfer(db, { sourceAccountId: 'a', destinationAccountId: 'b', amountPaise: 1000,
    occurredAt: '2090-01-04', description: 'Move' });
  const before = await summaryFor(db, plan, pid);
  const allocation = before.allocations.find(a => a.categoryId === 'cat_food');
  assert.equal(allocation.remainingPaise, 1100);
  const rows = await related(db, before, 'cat_food');
  assert.equal(rows.count, 1);
  await saveEntry(db, { ...input, amountPaise: 10999 }, rows.sections[0].data[0]);
  await saveAllocation(db, id, pid, 'cat_food', 12000, allocation.id);
  await saveAllocation(db, id, pid, 'cat_food', 10000, allocation.id);
  const after = await summaryFor(db, plan, pid);
  assert.equal(after.allocations.find(a => a.id === allocation.id).remainingPaise, -999);
  const home = await getDashboardHighlights(db, '2090-01-10', '2090-02-09');
  assert.equal(home.budgets[0].remainingPaise, after.overallRemainingPaise);
  assert.equal(home.budgets[0].spentPaise, 10999);
});

test('custom rollover is applied once, archive pauses it and historical category limits survive removal', async t => {
  const db = await fixture(t);
  const id = await createBudget(db, { name: 'Custom', periodType: 'custom', startDate: '2091-01-01',
    customEndDate: '2091-01-03', totalLimitPaise: 20000, isRecurring: true, rolloverMode: 'both' });
  const budget = (await catalog(db))[0];
  const first = (await budgetData(db, budget, '2091-01-02')).periods[0];
  await saveAllocation(db, id, first.id, 'cat_food', 5000);
  await setBudgetArchived(db, id, true);
  const next = addBudgetDays(first.period_end, 1);
  assert.equal(await advanceBudgetPeriodsThrough(db, id, next), 0);
  await setBudgetArchived(db, id, false);
  const plan = await budgetData(db, budget, next);
  assert.equal(await advanceBudgetPeriodsThrough(db, id, next), 0);
  assert.equal(plan.periods.length, 2);
  const current = await summaryFor(db, plan, plan.periods[0].id);
  const item = current.allocations.find(a => a.categoryId === 'cat_food');
  assert.equal(current.overallRolloverInPaise, 20000);
  assert.equal(current.overallRemainingPaise, 40000);
  assert.equal(item.rolloverInPaise, 5000);
  await assert.rejects(saveAllocation(db, id, first.id, 'cat_food', 2000, item.id), /editable/);
  await saveAllocation(db, id, current.period.id, 'cat_food', 3000, item.id);
  await removeAllocation(db, id, current.period.id, item.id);
  const closed = await summaryFor(db, plan, first.id);
  assert.equal(closed.allocations.find(a => a.categoryId === 'cat_food').limitPaise, 5000);
  assert.equal((await db.getAllAsync('SELECT id FROM transactions')).length, 0);
});

test('overlapping focus and catalog refreshes advance an overdue budget only once', async t => {
  const db = await fixture(t);
  await createBudget(db, { name: 'Living', periodType: 'monthly', startDate: '2091-01-01',
    totalLimitPaise: 50050, isRecurring: true, rolloverMode: 'surplus' });
  const [budget] = await catalog(db);
  const transaction = db.withTransactionAsync;
  let calls = 0;
  db.withTransactionAsync = fn => { calls++; return transaction(fn); };
  const refresh = () => budgetData(db, budget, '2091-02-01');
  const [a, b] = await Promise.all([refresh(), refresh()]);
  assert.deepEqual(a.periods, b.periods);
  assert.equal(a.periods.length, 2);
  assert.equal(a.periods[0].rollover_in_paise, 50050);
  await refresh();
  assert.equal(calls, 1);
});
