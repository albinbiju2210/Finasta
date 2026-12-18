const {setup}=require('../scripts/ledger-fixture.cjs');
const {loadActivity,activityView,all}=require('../src/components/transaction-model.ts');
const {createSession}=require('../src/intelligence/session.ts');
const {snapshot,recover}=require('../src/intelligence/history.ts');
const {empty,update}=require('../src/intelligence/conversation.ts');
const assert=require('node:assert/strict');
require('node:test')('bounded synthetic history, search, context and exact totals',async t=>{
 const db=await setup(t);
 let chats=empty();
 for(let j=0;j<5;j++){
  if(j)chats=update(chats,{type:'new'});
  for(let i=1;i<=30;i++)chats=update(chats,{type:'answer',turn:{asked:i,answered:i,question:'Food',message:'Synthetic',response:null}});
 }
 for(const n of process.env.FINASTA_SCALE?[1000,10000,50000]:[1000]){
  await db.execAsync(`WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<${n})
 INSERT INTO transactions(id,account_id,category_id,type,amount_paise,occurred_at,description)
 SELECT 'bulk'||x,'a','cat_food','expense',11,'2026-03-01','Food '||x FROM n WHERE x>(SELECT count(*) FROM transactions)`);
  const s=createSession(db,Date.now,()=>'2026-03-16'),stats={n};
  let last=performance.now();
  const mark=k=>{stats[k]=+(performance.now()-last).toFixed(2);last=performance.now();};
  const {entries}=await loadActivity(db);mark('activity');
  const v=activityView(entries,all,'');mark('view');
  assert.equal(v.totals.expenses,n*11);
  const f=activityView(entries,{...all,type:'expense'},'food 99');mark('filter');
  assert.ok(f.count>0&&f.count<n);
  const one=await loadActivity(db,{ordinaryId:'bulk99'});mark('target');
  assert.deepEqual(one.entries,entries.filter(x=>x.id==='bulk99'));
  assert.equal((await loadActivity(db,{ordinaryId:"unknown' OR 1=1"})).entries.length,0);
  mark('missing');
  const r=await s.send('Show my transactions');mark('list');
  assert.equal(r.message.split('bulk').length,6);
  const a=await s.send('How much did I spend on food this month?');mark('summary');
  assert.ok(a.message.replaceAll(',','').includes((n*11/100).toFixed(2)),a.message);
  assert.equal((await s.send('Show me the transactions')).message.split('bulk').length,6);mark('context');
  for(let i=0;i<100;i++)assert.equal(recover(snapshot(chats)).threads[4].turns.length,10);
  mark('history100');stats.rssMiB=Math.round(process.memoryUsage().rss/1048576);console.log(stats);
  assert.deepEqual(await db.getAllAsync('PRAGMA foreign_key_check'),[]);
  assert.equal((await db.getFirstAsync('PRAGMA integrity_check')).integrity_check,'ok');
 }
});
