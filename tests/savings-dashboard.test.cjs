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
const { getDashboardHighlights, getMonthlyFinanceOverview } = require('../src/core/financial-analytics.ts');
const { createBudget } = require('../src/core/budget-workflows.ts');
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

const {
  createSavingsGoal, listSavingsGoals, listSavingsContributions, setSavingsGoalPaused,
  updateSavingsGoal, setSavingsArchived, recordSavingsContribution, cancelSavingsGoal,
} = require('../src/core/savings-goals.ts');
const { getAccountBalances } = require('../src/core/account-balances.ts');
const { loadActivity } = require('../src/components/transaction-model.ts');
const { savingsAmount, savingsSummary, goalState, savingsProgress, submitOnce } = require('../src/components/savings-model.ts');

const startDate = '2090-01-01';
const draft = { name: 'Reserve', startDate, targetDate: '2090-01-31', targetAmountPaise: 10000 };
const add = (db, goalId, amountPaise) => recordSavingsContribution(db,
  { goalId, amountPaise, contributedAt: '2090-01-10', notes: 'Tracked' });
const highlights = db => getDashboardHighlights(db, '2090-01-10', '2090-02-09');
const summary = async db => savingsSummary(await listSavingsGoals(db));

test('empty savings ignores account balances and exact INR inputs reject unsafe rounding', async t => {
  const db = await fixture(t);
  await db.runAsync("UPDATE accounts SET opening_balance_paise = 100000 WHERE id = 'a'");
  assert.deepEqual(await summary(db), { active: 0, completed: 0, saved: 0, remaining: 0, target: 0, percent: 0, fraction: 0 });
  assert.equal(savingsAmount(' 010.05 '), 1005);
  assert.equal(savingsAmount('0.01'), 1);
  assert.equal(savingsAmount('', true), 0);
  for (const input of ['', '0', '-1', '12.345', '1e2', '90071992547409.92']) {
    assert.throws(() => savingsAmount(input), /INR/);
  }
  for (const targetAmountPaise of [0, -1, 1.01, Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(createSavingsGoal(db, { ...draft, targetAmountPaise }), /target amount/);
  }
  await assert.rejects(createSavingsGoal(db, { ...draft, targetDate: '2090-02-29' }), /valid target date/);
  await assert.rejects(createSavingsGoal(db, { ...draft, targetDate: '2089-12-31' }), /before/);
  assert.equal((await listSavingsGoals(db)).length, 0);
});

test('opening savings is one atomic ledger entry, dates and progress use recorded paise', async t => {
  const db = await fixture(t);
  await assert.rejects(createSavingsGoal(db, { ...draft, initialPaise: -1 }), /contribution amount/);
  assert.equal((await listSavingsGoals(db)).length, 0);
  const id = await createSavingsGoal(db, { ...draft, initialPaise: 2900, icon: 'Reserve' });
  const [goal] = await listSavingsGoals(db);
  assert.equal(goal.icon, 'Reserve');
  assert.equal(goalState(goal, startDate), 'In progress');
  assert.equal(goalState(goal, '2090-02-01'), 'Overdue');
  assert.equal((await summary(db)).percent, 29);
  await add(db, id, 6101);
  assert.equal(goalState((await listSavingsGoals(db))[0], startDate), 'Near target');
  assert.equal((await summary(db)).remaining, 999);
  await add(db, id, 1050);
  const [done] = await listSavingsGoals(db);
  assert.equal(done.status, 'completed');
  assert.equal(done.contributed_paise, 10051);
  assert.deepEqual(savingsProgress(done.contributed_paise, 10000), { remaining: 0, percent: 100, fraction: 1 });
  assert.deepEqual((await listSavingsContributions(db, id)).map(e => e.amount_paise), [1050, 6101, 2900]);
  await assert.rejects(add(db, id, 1));
  await assert.rejects(updateSavingsGoal(db, id, draft));
  assert.equal((await summary(db)).completed, 1);
  assert.equal((await highlights(db)).savingsGoals.length, 0);
});

test('multiple goals use weighted active totals, paused highlights and completed counts separately', async t => {
  const db = await fixture(t);
  const id = await createSavingsGoal(db, { ...draft, initialPaise: 5000 });
  await createSavingsGoal(db, { ...draft, name: 'Study', targetAmountPaise: 15000 });
  await createSavingsGoal(db, { ...draft, name: 'Trip', initialPaise: 10000 });
  assert.deepEqual(await summary(db), { saved: 5000, target: 25000, remaining: 20000,
    fraction: 0.2, percent: 20, active: 2, completed: 1 });
  await setSavingsGoalPaused(db, id, true);
  assert.equal((await summary(db)).saved, 0);
  assert.equal((await highlights(db)).savingsGoals.find(g => g.id === id).savedPaise, 5000);
  await assert.rejects(add(db, id, 1));
});

test('edit, archive and restore preserve unrelated metadata, lifecycle and linked history', async t => {
  const db = await fixture(t);
  const id = await createSavingsGoal(db, { ...draft, initialPaise: 1234 });
  await db.runAsync('UPDATE savings_goals SET configuration_json = ? WHERE id = ?', '{"other":42}', id);
  await db.runAsync("UPDATE savings_contributions SET account_id='a' WHERE goal_id=?", id);
  const history = () => db.getAllAsync('SELECT * FROM savings_contributions WHERE goal_id=?', id);
  const original = await history();
  await updateSavingsGoal(db, id, { ...draft, name: 'Travel', description: 'Train', icon: 'Travel',
    targetAmountPaise: 4000, targetDate: null });
  const [goal] = await listSavingsGoals(db);
  assert.deepEqual([goal.name, goal.description, goal.icon, goal.target_date], ['Travel', 'Train', 'Travel', null]);
  assert.equal((await summary(db)).remaining, 2766);
  await setSavingsArchived(db, id, true);
  assert.equal((await summary(db)).active, 0);
  assert.equal((await highlights(db)).savingsGoals.length, 0);
  await assert.rejects(add(db, id, 1), /Restore/);
  await assert.rejects(updateSavingsGoal(db, id, draft), /Restore/);
  await setSavingsArchived(db, id, false);
  assert.equal((await highlights(db)).savingsGoals[0].savedPaise, 1234);
  await setSavingsGoalPaused(db, id, true);
  await setSavingsArchived(db, id, true);
  await setSavingsArchived(db, id, false);
  assert.equal((await listSavingsGoals(db))[0].status, 'paused');
  await updateSavingsGoal(db, id, { ...draft, targetAmountPaise: 1200 });
  assert.equal((await listSavingsGoals(db))[0].status, 'completed');
  assert.equal(JSON.parse((await db.getFirstAsync('SELECT configuration_json FROM savings_goals')).configuration_json).other, 42);
  assert.deepEqual(await history(), original);
});

test('archive never turns a cancelled goal into an active goal', async t => {
  const db = await fixture(t);
  const id = await createSavingsGoal(db, draft);
  await cancelSavingsGoal(db, id);
  await setSavingsArchived(db, id, true);
  await setSavingsArchived(db, id, false);
  assert.equal((await listSavingsGoals(db))[0].status, 'cancelled');
  await assert.rejects(add(db, id, 100));
});

test('contributions leave account, Activity, transfer, budget and monthly analytics snapshots unchanged', async t => {
  const db = await fixture(t);
  await db.runAsync("UPDATE accounts SET opening_balance_paise=50000 WHERE id='a'");
  await createBudget(db, { name: 'Plan', periodType: 'monthly', startDate, totalLimitPaise: 20000 });
  await saveEntry(db, { accountId: 'a', categoryId: 'cat_food', type: 'expense', amountPaise: 9000,
    description: 'Lunch', occurredAt: '2090-01-04T12:00:00' });
  await createAccountTransfer(db, { sourceAccountId: 'a', destinationAccountId: 'b', amountPaise: 1000,
    occurredAt: '2090-01-04', description: 'Move' });
  const snapshot = async () => ({
    accounts: await getAccountBalances(db), activity: await loadActivity(db),
    transfers: await db.getAllAsync('SELECT * FROM account_transfers'),
    month: await getMonthlyFinanceOverview(db, startDate, draft.targetDate),
    budgets: (await highlights(db)).budgets,
  });
  const before = await snapshot();
  assert.equal(before.month.expensesPaise, 9000);
  assert.equal(before.month.incomePaise, 0);
  assert.equal(before.budgets[0].spentPaise, 9000);
  assert.equal(before.accounts.find(a => a.id === 'a').current_balance_paise, 40000);
  const id = await createSavingsGoal(db, { ...draft, initialPaise: 1500 });
  await add(db, id, 2401);
  assert.deepEqual(await snapshot(), before);
  const [item] = (await highlights(db)).savingsGoals;
  assert.equal(item.savedPaise, (await summary(db)).saved);
  assert.equal(item.targetPaise, (await summary(db)).target);
  assert.equal(item.savedPaise, 3901);
  assert.equal((await db.getAllAsync('SELECT id FROM savings_contributions WHERE account_id IS NOT NULL OR transaction_id IS NOT NULL')).length, 0);
});

test('double submit saves once and releases after errors, and unsafe totals roll back', async t => {
  const db = await fixture(t);
  const lock = { current: false };
  const create = () => createSavingsGoal(db, { ...draft, targetAmountPaise: Number.MAX_SAFE_INTEGER });
  await Promise.all([submitOnce(lock, create), submitOnce(lock, create)]);
  const goals = await listSavingsGoals(db);
  assert.equal(goals.length, 1);
  const id = goals[0].id;
  await assert.rejects(submitOnce(lock, () => add(db, id, -1)));
  const log = () => add(db, id, 2);
  await Promise.all([submitOnce(lock, log), submitOnce(lock, log)]);
  await assert.rejects(add(db, id, Number.MAX_SAFE_INTEGER));
  assert.equal((await listSavingsContributions(db, id)).length, 1);
  assert.equal((await summary(db)).saved, 2);
});

test('archive filtering precedes the highlight cap and preserves priority ordering', async t => {
  const db = await fixture(t);
  for (let i = 1; i <= 6; i++) {
    const id = await createSavingsGoal(db, { ...draft, name: 'Goal ' + i });
    await db.runAsync('UPDATE savings_goals SET priority=? WHERE id=?', i, id);
    if (i === 6) await setSavingsArchived(db, id, true);
  }
  assert.deepEqual((await highlights(db)).savingsGoals.map(item => item.name),
    ['Goal 5', 'Goal 4', 'Goal 3', 'Goal 2', 'Goal 1']);
});

test('invalid edits preserve the goal and excessive combined totals never round', async t => {
  const db = await fixture(t);
  const id = await createSavingsGoal(db, draft);
  const before = await listSavingsGoals(db);
  assert.equal(goalState(before[0], startDate), 'Not started');
  await assert.rejects(updateSavingsGoal(db, id, { ...draft, targetDate: '2089-01-01' }), /before/);
  await assert.rejects(updateSavingsGoal(db, id, { ...draft, targetAmountPaise: -5 }), /target/);
  assert.deepEqual(await listSavingsGoals(db), before);
  await createSavingsGoal(db, { ...draft, targetAmountPaise: Number.MAX_SAFE_INTEGER });
  assert.equal(await summary(db), null);
  assert.equal((await listSavingsGoals(db)).length, 2);
});
