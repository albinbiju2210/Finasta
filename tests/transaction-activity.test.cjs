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
const { getMonthlyFinanceOverview, getDashboardHighlights } = require('../src/core/financial-analytics.ts');
const { getAccountBalances } = require('../src/core/account-balances.ts');
const { createBudget } = require('../src/core/budget-workflows.ts');
const { createAccountTransfer } = require('../src/core/account-transfers.ts');
const { activityView, all, loadActivity, parseAmount, period, removeEntry, saveEntry, validate, validDay } =
  require('../src/components/transaction-model.ts');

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

const draft = { account: 'a', type: 'expense', category: 'cat_food', date: '2026-02-12', amount: '25.09', description: 'Lunch' };

test('Activity accepts exact paise, valid dates and local month boundaries', () => {
  for (const bad of ['-1', '1e2', '0', '0.009', '90071992547409.92']) assert.equal(parseAmount(bad), null);
  assert.equal(parseAmount('0.01'), 1);
  assert.equal(validDay('2026-02-29'), false);
  assert.deepEqual(period(true, new Date(2024, 2, 1)), { start: '2024-02-01', end: '2024-02-29' });
});

test('Activity edits reconcile account, dashboard, category, budget and transfer totals', async t => {
  const db = await fixture(t);
  await createBudget(db, { name: 'Test', periodType: 'monthly', startDate: '2026-02-01', totalLimitPaise: 50000 });
  const data = await loadActivity(db);
  assert.equal(data.entries.length, 0);
  await saveEntry(db, validate(draft, data));
  const row = (await loadActivity(db)).entries[0];
  const spent = async () => (await getDashboardHighlights(db, '2026-02-15', '2026-03-15')).budgets[0].spentPaise;
  assert.equal(await spent(), 2509);
  await saveEntry(db, validate({ ...draft, category: 'cat_transport', account: 'b', amount: '14.38' }, data, row), row);
  assert.equal(await spent(), 1438);
  await createAccountTransfer(db, { sourceAccountId: 'a', destinationAccountId: 'b', amountPaise: 200, occurredAt: draft.date, description: 'Move' });
  const balances = await getAccountBalances(db);
  assert.equal(balances.find(a => a.id === 'b').current_balance_paise, -1238);
  assert.equal(balances.find(a => a.id === 'a').current_balance_paise, -200);
  const summary = await getMonthlyFinanceOverview(db, '2026-02-01', '2026-02-28');
  assert.equal(summary.expenseByCategory[0].categoryId, 'cat_transport');
  const view = activityView((await loadActivity(db)).entries, all, '');
  assert.equal(view.count, 1);
  assert.deepEqual(view.totals, { income: 0, expenses: 1438, net: summary.netPaise });
  await removeEntry(db, row);
  assert.equal(await spent(), 0);
});

test('Activity retains credit and archived history, protects linked EMI and groups filtered results beyond 20 rows', async t => {
  const db = await fixture(t);
  const data = await loadActivity(db);
  for (let i = 0; i < 22; i++) await saveEntry(db, validate({ ...draft, date: '2026-02-13' }, data));
  await db.execAsync(`
    INSERT INTO transactions(id,account_id,type,amount_paise,description,occurred_at)
    VALUES ('pay','b','expense',9000,'Loan','2026-02-01T08:15:00'), ('card','c','income',6000,'Card','2026-02-03');
    INSERT INTO financial_commitments(id,name,commitment_type,amount_paise,frequency,start_date)
      VALUES ('loan','Test','emi',9000,'monthly','2026-02-01');
    INSERT INTO commitment_payments(id,commitment_id,transaction_id,amount_paise,paid_at,interest_paid_paise,principal_paid_paise)
      VALUES ('cp','loan','pay',9000,'2026-02-01T08:15:00',800,8200);
    UPDATE accounts SET archived_at=CURRENT_TIMESTAMP WHERE id='b';
  `);
  const result = await loadActivity(db);
  const pay = result.entries.find(item => item.id === 'pay');
  assert.equal(result.accounts.some(a => a.id === 'b'), false);
  assert.equal(result.historical.some(a => a.id === 'b'), true);
  assert.equal(activityView(result.entries, all, '').sections.length, 3);
  const one = activityView(result.entries, { ...all, start: '2026-02-01', end: '2026-02-01', account: 'b', category: null }, 'LOAN');
  assert.equal(one.count, 1);
  assert.equal(one.totals.expenses, 800);
  assert.equal(activityView(result.entries, all, '').totals.income, 0);
  assert.equal(activityView(result.entries, all, '').totals.expenses, 22 * 2509 + 800);
  await assert.rejects(removeEntry(db, pay));
  assert.equal(typeof validate(draft, result, pay), 'string');
  const input = validate({ ...draft, date: '2026-02-01', amount: '90', account: 'b' }, result, pay);
  assert.equal(input.occurredAt, pay.occurred_at);
  await saveEntry(db, { ...input, occurredAt: '2026-02-05T12:00:00' }, pay);
  assert.equal((await db.getFirstAsync("SELECT paid_at FROM commitment_payments WHERE id='cp'")).paid_at, '2026-02-05T12:00:00');
});
