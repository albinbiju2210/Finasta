const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { DatabaseSync } = require('node:sqlite');
const { sha256 } = require('js-sha256');
const { setup, adapter, open } = require('../scripts/ledger-fixture.cjs');
const { initializeDatabase } = require('../src/core/database/index.ts');
const { post } = require('../src/core/personal.ts');
const { exportBackup, inspectBackup, restoreBackup } = require('../src/core/recovery.ts');
const { seal, unseal } = require('../src/core/backup-security.ts');
const { progress } = require('../src/core/backup-progress.ts');

test('stage cancellation and invalid formats never authorize replacement', async t=>{
  const db=await setup(t);
  const text=await exportBackup(db,'test');
  const password=randomBytes(24).toString('hex');
  const stages=[];
  const encrypted=await seal(text,password,password,randomBytes,progress((name,ms)=>stages.push([name,ms])));
  assert.deepEqual(stages.map(x=>x[0]),['randomness','key derivation','key ready','encryption','encryption complete']);
  assert.ok(stages.every(([,n],i)=>i===0 || n>=stages[i-1][1]));
  const controller=new AbortController();
  controller.abort();
  await assert.rejects(unseal(encrypted,password,progress(()=>{},controller.signal)),/canceled/);
  const {image}=JSON.parse(text);
  image.schema=9;
  const invalid=JSON.stringify({image,sha256:sha256(JSON.stringify(image))});
  await assert.rejects(inspectBackup(invalid,await setup(t)),/incompatible/);
  const original=JSON.parse(text).image.tables;
  assert.deepEqual(JSON.parse(await exportBackup(db,'test')).image.tables,original);
});

// This worker only receives the path of a newly created synthetic SQLite file.
// Exit synchronously at precise service boundaries before JS cleanup can run.
async function interrupt() {
  const {adapter}=require('./scripts/ledger-fixture.cjs');
  const {DatabaseSync}=require('node:sqlite');
  const {initializeDatabase}=require('./src/core/database/index.ts');
  const {restoreBackup}=require('./src/core/recovery.ts');
  const {unseal}=require('./src/core/backup-security.ts');
  const {sha256}=require('js-sha256');
  const {file,point,password,encrypted}=JSON.parse(require('node:fs').readFileSync(0,'utf8'));
  const db=adapter(new DatabaseSync(file));
  const scratch=adapter(new DatabaseSync(':memory:'));
  if(point==='migration'){
    const run=db.runAsync;
    db.runAsync=async(sql,...args)=>{
      const result=await run(sql,...args);
      if(sql.includes('schema_migrations') && args[0]===8) process.exit(73);
      return result;
    };
  }
  await initializeDatabase(db);
  await initializeDatabase(scratch);
  let replacements=0;
  function checkpoint(name) {
    if(name==='database preparation') replacements++;
    if((replacements===2?'destination ':'')+name===point) process.exit(72);
  }
  const {text}=await unseal(encrypted,password,checkpoint);
  const run=db.runAsync;
  db.runAsync=async(sql,...args)=>{
    const result=await run(sql,...args);
    if(sql.startsWith('INSERT INTO "transactions"')) checkpoint('transactions inserted');
    return result;
  };
  await restoreBackup(db,text,scratch,sha256(text),checkpoint);
  checkpoint('committed');
}

test('abrupt exit at authenticated restore boundaries reopens one complete ledger',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'finasta-stages-'));
  const file=path.join(dir,'synthetic.sqlite');
  let connection;
  t.after(()=>{connection?.close();fs.rmSync(dir,{recursive:true,force:true});});
  async function reopen(){
    connection?.close();
    connection=new DatabaseSync(file);
    const handle=adapter(connection);
    await initializeDatabase(handle);
    assert.equal(connection.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
    assert.deepEqual(connection.prepare('PRAGMA foreign_key_check').all(),[]);
    return handle;
  }
  const before=JSON.parse(await exportBackup(await reopen(),'test')).image.tables;
  const source=await setup(t);
  await post(source,open());
  const text=await exportBackup(source,'test');
  const after=JSON.parse(text).image.tables;
  assert.notDeepEqual(after,before);
  const password=randomBytes(24).toString('hex');
  const encrypted=await seal(text,password,password,randomBytes);
  for(const point of ['key derivation','key ready','decryption complete','validation',
    'database preparation','destination replacement','destination transactions inserted',
    'destination post-restore verification','destination verification complete','destination committed']){
    connection.close();
    connection=undefined;
    const child=spawnSync(process.execPath,['-e','('+interrupt.toString()+')()'],{
      cwd:path.dirname(require.resolve('../package.json')),encoding:'utf8',input:JSON.stringify({file,point,password,encrypted}),
    });
    assert.equal(child.status,72,point+' '+child.stderr);
    const rows=JSON.parse(await exportBackup(await reopen(),'test')).image.tables;
    assert.deepEqual(rows,point==='destination committed'?after:before,point);
  }
  const target=await reopen();
  await restoreBackup(target,text,await setup(t),sha256(text));
  assert.deepEqual(JSON.parse(await exportBackup(await reopen(),'test')).image.tables,after);
});

test('process death after the v8 marker insert rolls back DDL and permits retry',async t=>{
  const {createV6}=require('../scripts/ledger-fixture.cjs');
  const {transaction}=require('../src/core/database/ownership.ts');
  const {applyPersonalMigration}=require('../src/core/database/personal.ts');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'finasta-migration-'));
  const file=path.join(dir,'synthetic.sqlite');
  let c=new DatabaseSync(file);
  t.after(()=>{c?.close();fs.rmSync(dir,{recursive:true,force:true});});
  const db=adapter(c);
  await createV6(db);
  await transaction(db,applyPersonalMigration);
  const before=c.prepare('SELECT * FROM sqlite_master ORDER BY rowid').all();
  c.close();
  c=undefined;
  const child=spawnSync(process.execPath,['-e','('+interrupt.toString()+')()'],{
    cwd:path.dirname(require.resolve('../package.json')),encoding:'utf8',input:JSON.stringify({file,point:'migration'}),
  });
  assert.equal(child.status,73,child.stderr);
  c=new DatabaseSync(file);
  assert.deepEqual(c.prepare('SELECT * FROM sqlite_master ORDER BY rowid').all(),before);
  const version=()=>c.prepare('SELECT max(version) v FROM schema_migrations').get().v;
  assert.equal(version(),7);
  await initializeDatabase(adapter(c));
  assert.equal(version(),8);
  assert.equal(c.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  assert.deepEqual(c.prepare('PRAGMA foreign_key_check').all(),[]);
});
