const assert = require('node:assert/strict');
const test = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { adapter, createV6, open, pay, date } = require('../scripts/ledger-fixture.cjs');
const { initializeDatabase: init, CURRENT_SCHEMA_VERSION, DATABASE_NAME } = require('../src/core/database/index.ts');
const { diagnose } = require('../src/core/database/personal.ts');
const { reportSource } = require('../src/core/report-source.ts');
const { post, totals } = require('../src/core/personal.ts');
const { getAccountBalances } = require('../src/core/account-balances.ts');
const { getMonthlyFinanceOverview, getRecentMovements, getDashboardHighlights } = require('../src/core/financial-analytics.ts');

function memory(t) {
  const con = new DatabaseSync(':memory:');
  t.after(() => con.close());
  return adapter(con);
}
const markers = db => db.getAllAsync('SELECT * FROM schema_migrations ORDER BY version');
const objects = db => db.getAllAsync('SELECT name,sql FROM sqlite_master ORDER BY name');

test('one v7 commit for a new database, no intermediate v6 on failure, concurrent startup coalesces', async t => {
  const db = memory(t);
  assert.equal(CURRENT_SCHEMA_VERSION, 7);
  assert.equal(DATABASE_NAME, 'finasta.db');
  const run = db.runAsync;
  db.runAsync = async (sql, ...args) => {
    const result = await run(sql, ...args);
    if (args[0] === 7) throw Error('interrupted before commit');
    return result;
  };
  await assert.rejects(init(db), /interrupted before commit/);
  assert.deepEqual(await objects(db), []);
  db.runAsync = run;
  const start = init(db);
  assert.equal(start, init(db));
  await start;
  assert.deepEqual((await markers(db)).map(row => row.version), [1,2,3,4,5,6,7]);
  assert.equal(await reportSource(db), 'personal_report_entries');
  assert.deepEqual(await diagnose(db), {ok:true});
});

test('empty v6 upgrades without reseeding and v7 reopens without DDL or data changes', async t => {
  const db = memory(t);
  await createV6(db);
  const before = await markers(db);
  await init(db);
  assert.deepEqual(await db.getAllAsync('SELECT * FROM categories'), []);
  const after = await markers(db);
  assert.deepEqual(after.slice(0,6), before);
  assert.equal(after.length, 7);
  const schema = await db.getFirstAsync('PRAGMA schema_version');
  const changes = await db.getFirstAsync('SELECT total_changes()');
  await init(db);
  assert.deepEqual(await markers(db), after);
  assert.deepEqual(await db.getFirstAsync('PRAGMA schema_version'), schema);
  assert.deepEqual(await db.getFirstAsync('SELECT total_changes()'), changes);
  assert.deepEqual(await diagnose(db), {ok:true});
});

test('unknown and damaged sources fail closed without repair, reseeding or classification', async t => {
  for (const [sql, reason] of [
    ['CREATE TABLE unrelated(id TEXT)', /without migration history/],
    ['DELETE FROM schema_migrations WHERE version=4', /migration identity/],
    ['CREATE TRIGGER extra AFTER INSERT ON accounts BEGIN SELECT 1; END', /Unexpected schema object/],
    ['CREATE TABLE personal_extra(id TEXT)', /Unexpected personal schema/],
    ["INSERT INTO accounts(id,name,type,opening_balance_paise) VALUES('a','A','bank',0.5)", /Invalid paise/],
    ["PRAGMA foreign_keys=OFF; INSERT INTO transactions(id,account_id,type,amount_paise,description,occurred_at) VALUES('x','absent','income',10,'Loan','2020-01-01')", /Foreign key mismatch/],
    ["INSERT INTO accounts(id,name,type) VALUES('a','A','bank'); INSERT INTO transactions(id,account_id,type,amount_paise,description,occurred_at) VALUES('personal:old','a','income',10,'Loan','2020-01-01')", /Reserved transaction ID/],
  ]) {
    const db = memory(t);
    if (!sql.includes('unrelated')) await createV6(db);
    await db.execAsync(sql);
    const before = await objects(db);
    const changes = await db.getFirstAsync('SELECT total_changes()');
    await assert.rejects(init(db), reason);
    assert.deepEqual(await objects(db), before);
    assert.deepEqual(await db.getFirstAsync('SELECT total_changes()'), changes);
    await assert.rejects(reportSource(db), /initialization/);
  }
});

test('abrupt process exit after marker insert recovers v6, retries, posts once and reconciles on disk', async t => {
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'finasta-rehearsal-'));
  const file = path.join(dir, 'synthetic.sqlite');
  let con = new DatabaseSync(file);
  t.after(() => {
    con?.close();
    for (const suffix of ['', '-journal', '-shm', '-wal']) fs.rmSync(file + suffix, {force:true});
    fs.rmdirSync(dir);
  });
  await createV6(adapter(con));
  con.exec("INSERT INTO accounts(id,name,type) VALUES('a','A','cash'),('b','B','bank'); INSERT INTO transactions(id,account_id,type,amount_paise,description,occurred_at) VALUES('old','a','income',321,'Borrowed','2020-01-15')");
  const before = await markers(adapter(con));
  con.close();
  con = null;
  const child = spawnSync(process.execPath, ['-e', `
    const { adapter } = require('./scripts/ledger-fixture.cjs');
    const db = adapter(new (require('node:sqlite').DatabaseSync)(process.argv[1]));
    const run = db.runAsync;
    db.runAsync = async (sql, ...args) => {
      const result = await run(sql, ...args);
      if (args[0] === 7) process.exit(77);
      return result;
    };
    require('./src/core/database/index.ts').initializeDatabase(db).catch(e => { console.error(e); process.exit(1); });
  `, file], {cwd:path.dirname(require.resolve('../package.json')), encoding:'utf8', timeout:15000});
  assert.equal(child.status, 77, child.stderr);
  con = new DatabaseSync(file);
  let db = adapter(con);
  assert.deepEqual(await markers(db), before);
  assert.equal((await objects(db)).some(row => row.name.startsWith('personal_')), false);
  await init(db);
  await post(db, open());
  await post(db, pay('P',1,100000,500));
  con.close();
  con = null;
  con = new DatabaseSync(file);
  db = adapter(con);
  await init(db);
  await post(db, pay('P',1,100000,500));
  assert.equal((await markers(db)).length, 7);
  assert.equal((await db.getFirstAsync('SELECT count(*) n FROM transactions')).n, 3);
  assert.equal((await totals(db)).owe, 400000);
  const balances = await getAccountBalances(db);
  assert.equal(balances.find(x => x.id === 'a').current_balance_paise, 500321);
  assert.equal(balances.find(x => x.id === 'b').current_balance_paise, -100500);
  const recent = await getRecentMovements(db);
  assert.equal(recent.find(row => row.id === 'old').category_name, 'income');
  assert.deepEqual(recent.filter(row => row.id !== 'old').map(row => row.category_name),
    ['Debts & Receivables', 'Debts & Receivables']);
  assert.equal((await getDashboardHighlights(db,date,date)).personal.owe, 400000);
  const finance = await getMonthlyFinanceOverview(db,date,date);
  assert.deepEqual([finance.incomePaise,finance.expensesPaise], [321,500]);
  assert.deepEqual(await diagnose(db), {ok:true});
});
