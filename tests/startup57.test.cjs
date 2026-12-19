const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { adapter, createV6 } = require('../scripts/ledger-fixture.cjs');
const { initializeDatabase } = require('../src/core/database/index.ts');
const { transaction } = require('../src/core/database/ownership.ts');
const { personalEnabled } = require('../src/core/report-source.ts');

test('repeated remount bursts survive an interrupted owner without duplicate migrations', async t => {
  const con = new DatabaseSync(':memory:');
  t.after(() => con.close());
  await createV6(adapter(con));
  con.exec("INSERT INTO accounts(id,name,type,opening_balance_paise) VALUES ('a','Fixture','cash',12345)");
  const before = con.prepare('SELECT * FROM accounts').all();
  let active = 0;
  let starts = 0;
  for (let cycle = 0; cycle < 10; cycle++) {
    const handles = Array.from({ length: 4 }, (_, n) => {
      const db = adapter(con);
      const begin = db.withTransactionAsync;
      db.withTransactionAsync = async fn => {
        assert.equal(active, 0);
        active++;
        starts++;
        try {
          await begin(async () => {
            await new Promise(resolve => setImmediate(resolve));
            await fn();
            if (n === 0) throw Error('provider interrupted');
          });
        } finally { active--; }
      };
      return db;
    });
    const settled = await Promise.allSettled(handles.map(db => {
      const first = initializeDatabase(db);
      assert.equal(initializeDatabase(db), first);
      return first;
    }));
    assert.match(settled[0].reason.message, /provider interrupted/);
    assert.equal(personalEnabled(handles[0]), false);
    await assert.rejects(transaction(handles[0], async () => assert.fail()), /Posting disabled/);
    for (let i = 1; i < handles.length; i++) {
      assert.equal(settled[i].status, 'fulfilled');
      assert.equal(personalEnabled(handles[i]), true);
      assert.deepEqual(await handles[i].getAllAsync('SELECT * FROM accounts'), before);
    }
    assert.equal(starts, 4 * (cycle + 1));
    // A leaked transaction would reject the next BEGIN.
    con.exec('BEGIN; ROLLBACK;');
    assert.deepEqual(con.prepare('SELECT version FROM schema_migrations ORDER BY version').all()
      .map(r => r.version), [1,2,3,4,5,6,7,8]);
    assert.deepEqual(con.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(con.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  }
});
