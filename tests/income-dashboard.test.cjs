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


const { createIncomePlan, updateIncomePlan, listIncomePlans, setIncomePlanActive, archivePlan } = require('../src/core/income-plans.ts');
const { getMonthlyFinanceOverview } = require('../src/core/financial-analytics.ts');
const { getAccountBalances } = require('../src/core/account-balances.ts');
const { occurrenceDates, planForecast } = require('../src/core/income-reporting.ts');
const { cashReport } = require('../src/components/analytics-model.ts');
const { draft, prepare, incomeDashboard, status } = require('../src/components/income-model.ts');
const { submitOnce } = require('../src/components/savings-model.ts');
const base = { ...draft(), name: 'Demo', amount: '10.01', start: '2024-01-31', description: 'Test only' };
const add = (db, extra = {}) => createIncomePlan(db, prepare({ ...base, ...extra }));
const today = '2024-02-15';
const read = (db, month = 0) => incomeDashboard(db, month, today);

test('empty, invalid amounts, calendar dates, and inverted ranges', async t => {
  const db = await fixture(t);
  const d = await read(db);
  assert.deepEqual([d.rows.length, d.remaining, d.report.actualPaise, d.upcoming.length], [0,0,0,0]);
  for (const amount of ['0', '-1', '.12', '1.111', '1e6', '900719925474099.12']) {
    assert.throws(() => prepare({ ...base, amount }));
  }
  for (const extra of [{ name: ' ' }, { start: '2023-02-29' }, { end: '2024-01-01' }]) {
    assert.throws(() => prepare({ ...base, ...extra }));
  }
});

test('one-time estimate, duplicate taps, edit, archive and restore preserve metadata and balances', async t => {
  const db = await fixture(t);
  const before = await getAccountBalances(db);
  const lock = { current: false };
  const work = () => add(db, { cycle: 'One time', start: today });
  await Promise.all([submitOnce(lock, work), submitOnce(lock, work)]);
  const d = await read(db);
  assert.equal(d.rows.length, 1);
  const plan = d.rows[0].plan;
  assert.equal(draft(plan).cycle, 'One time');
  assert.equal(d.upcoming[0].date, today);
  assert.equal(d.report.expectedPaise, 1001);
  assert.equal((await read(db, 1)).report.expectedPaise, 0);
  assert.equal(status(plan, '2024-02-16'), 'Completed');
  await updateIncomePlan(db, plan.id, prepare({ ...draft(plan), amount: '17.33' }));
  assert.equal((await read(db)).report.expectedPaise, 1733);
  await db.runAsync('UPDATE income_plans SET configuration_json=?', '{"other":7}');
  await assert.rejects(archivePlan(db, plan, true));
  await archivePlan(db, (await listIncomePlans(db))[0], true);
  const archived = await read(db);
  assert.equal(archived.rows[0].state, 'Archived');
  assert.equal(archived.report.expectedPaise, 0);
  await assert.rejects(setIncomePlanActive(db, plan.id, true));
  await archivePlan(db, archived.rows[0].plan, false);
  assert.equal((await read(db)).rows[0].state, 'Inactive');
  await setIncomePlanActive(db, plan.id, true);
  const restored = (await listIncomePlans(db))[0];
  assert.equal(JSON.parse(restored.configuration_json).other, 7);
  assert.equal(restored.description, 'Test only');
  assert.deepEqual(await getAccountBalances(db), before);
  assert.equal((await db.getFirstAsync('SELECT count(*) AS n FROM transactions')).n, 0);
});

test('monthly anchor, weekly and daily bounds, leap years and irregular schedules', async t => {
  const db = await fixture(t);
  for (const [cycle, start, end, expected] of [
    ['monthly','2024-01-31','2024-03-31',['2024-01-31','2024-02-29','2024-03-31']],
    ['weekly','2024-01-31','2024-02-07',['2024-01-31','2024-02-07']],
    ['daily','2024-02-28','2024-03-01',['2024-02-28','2024-02-29','2024-03-01']],
    ['yearly','2020-02-29','2025-02-28',['2024-02-29']],
    ['irregular','2024-01-01','',[]],
  ]) {
    const id = await add(db, { cycle, start, end });
    const p = (await listIncomePlans(db)).find(r => r.id === id);
    assert.deepEqual(occurrenceDates(p, '2024-01-01','2024-03-31'), expected);
    if (cycle === 'yearly') assert.deepEqual(occurrenceDates(p, '2025-01-01','2025-03-31'), ['2025-02-28']);
  }
  for (const offset of [-1, 0, 1, 2, 'history']) {
    const r = await read(db, offset);
    assert.equal(r.report.expectedPaise, (await planForecast(db, r.from, r.to)).total);
    assert.equal([...r.upcoming, ...r.past].reduce((n,x) => n + x.count * x.plan.expected_amount_paise,0), r.report.expectedPaise);
  }
});

test('Activity receipts count once across overlapping plans, credit excluded, Analytics and Home agree', async t => {
  const db = await fixture(t);
  const id = await add(db, { start: today });
  await add(db, { start: today, name: 'Other' });
  for (const n of [300, 450]) await saveEntry(db, { accountId: 'a', categoryId: 'cat_salary',
    type: 'income', amountPaise: n, description: 'Demo', occurredAt: today + 'T12:00:00' });
  await db.execAsync(`INSERT INTO transactions(id,account_id,type,amount_paise,description,occurred_at)
    VALUES ('c','c','income',20000,'Demo','2024-02-15')`);
  const d = await read(db, 'to date');
  assert.equal(d.report.actualPaise, 750);
  assert.equal(d.remaining, 1252);
  assert.equal(d.difference, -1252);
  const analytics = await cashReport(db, { label: 'This month' }, today);
  assert.equal(d.report.actualPaise, analytics.current.total.income);
  assert.equal(d.report.expectedPaise, analytics.plans.total);
  assert.equal((await getMonthlyFinanceOverview(db, d.from, today)).incomePaise, 750);
  await setIncomePlanActive(db, id, false);
  const after = await read(db, 'to date');
  assert.equal(after.report.actualPaise, 750);
  assert.equal(after.report.expectedPaise, 1001);
  assert.equal(after.upcoming.length, 1);
});

test('large source catalog retains one schedule summary per source per time group', async t => {
  const db = await fixture(t);
  await db.execAsync(`WITH RECURSIVE seq(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM seq WHERE i<1500)
    INSERT INTO income_plans(id,name,income_type,expected_amount_paise,frequency,start_date)
    SELECT i,'Plan '||i,'other',1,'daily','2024-01-01' FROM seq`);
  const d = await read(db);
  assert.equal(d.upcoming.length, 1500);
  assert.equal(d.past.length, 1500);
  assert.equal(d.report.expectedPaise, 1500 * 29);
});

test('unsafe combined totals remain unavailable while the offending plan can be edited', async t => {
  const db = await fixture(t);
  const id = await createIncomePlan(db, { ...prepare(base), frequency: 'daily', expectedAmountPaise: Number.MAX_SAFE_INTEGER });
  const failed = await read(db);
  assert.equal(failed.report, null);
  assert.equal(failed.remaining, null);
  assert.equal(failed.rows[0].plan.id, id);
  await updateIncomePlan(db, id, prepare(base));
  assert.equal((await read(db)).report.expectedPaise, 1001);
});
