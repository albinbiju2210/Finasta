const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { adapter, createV6 } = require('../scripts/ledger-fixture.cjs');
const { initializeDatabase } = require('../src/core/database/index.ts');
const { transaction } = require('../src/core/database/ownership.ts');
const { personalEnabled } = require('../src/core/report-source.ts');

async function setup(t) {
  const con = new DatabaseSync(':memory:');
  t.after(() => con.close());
  const db = adapter(con);
  await createV6(db);
  con.exec("INSERT INTO accounts(id,name,type,opening_balance_paise) VALUES ('a','Synthetic','cash',12345)");
  const before = con.prepare('SELECT * FROM accounts').all();
  function reconcile() {
    assert.deepEqual(con.prepare('SELECT * FROM accounts').all(), before);
    assert.deepEqual(con.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(con.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.equal(con.prepare('SELECT max(version) v FROM schema_migrations').get().v, 8);
  }
  return { con, db, reconcile };
}

test('two provider wrappers sharing SQLite never issue overlapping BEGINs', async t => {
  const { con, db, reconcile } = await setup(t);
  const second = adapter(con);
  const trace = [];
  for (const [label, handle] of [['a', db], ['b', second]]) {
    const begin = handle.withTransactionAsync;
    handle.withTransactionAsync = async task => {
      trace.push(label + ' BEGIN');
      await begin(task);
      trace.push(label + ' COMMIT');
    };
  }
  const first = initializeDatabase(db);
  assert.equal(initializeDatabase(db), first);
  await Promise.all([first, initializeDatabase(second)]);
  assert.deepEqual(trace, ['a BEGIN', 'a COMMIT', 'b BEGIN', 'b COMMIT']);
  reconcile();
});

test('posting requested during setup waits for committed schema and shares nested scope', async t => {
  const { db, reconcile } = await setup(t);
  const ready = initializeDatabase(db);
  const posting = transaction(db, async tx => {
    assert.ok(personalEnabled(tx));
    await transaction(tx, async nested => {
      assert.equal(tx, nested);
      await nested.runAsync("INSERT INTO accounts(id,name,type) VALUES ('b','Test','bank')");
    });
  });
  await Promise.all([ready, posting]);
  assert.equal((await db.getFirstAsync('SELECT count(*) n FROM accounts')).n, 2);
  await transaction(db, async tx => { await tx.runAsync("DELETE FROM accounts WHERE id='b'"); });
  reconcile();
});

test('failed startup rolls back, blocks queued posting and permits explicit retry', async t => {
  const { db, con, reconcile } = await setup(t);
  const begin = db.withTransactionAsync;
  let interrupt = true;
  db.withTransactionAsync = task => begin(async () => {
    await task();
    if (interrupt) throw Error('interrupted before commit');
  });
  const attempt = initializeDatabase(db);
  let ran = false;
  const queued = transaction(db, async () => { ran = true; });
  await Promise.all([
    assert.rejects(attempt, /interrupted before commit/),
    assert.rejects(queued, /Posting disabled/),
  ]);
  assert.equal(ran, false);
  assert.equal(personalEnabled(db), false);
  assert.equal(con.prepare('SELECT max(version) v FROM schema_migrations').get().v, 6);
  interrupt = false;
  await initializeDatabase(db);
  reconcile();
});
