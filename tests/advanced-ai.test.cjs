const test=require('node:test');
const assert=require('node:assert/strict');
const {setup}=require('../scripts/ledger-fixture.cjs');
const {parseCommand,patch,amount,actions}=require('../src/intelligence/commands.ts');
const {createSession}=require('../src/intelligence/session.ts');
const {recover,snapshot}=require('../src/intelligence/history.ts');
const {empty,update}=require('../src/intelligence/conversation.ts');
const {pace}=require('../src/intelligence/analysis.ts');
const {getMonthlyFinanceOverview}=require('../src/core/financial-analytics.ts');
const day='2026-03-16';
async function fixture(t){
 const db=await setup(t);
 await db.execAsync("UPDATE accounts SET name='Cash' WHERE id='a'; INSERT INTO categories(id,type,name) VALUES('fuel','expense','Fuel')");
 return {db,s:createSession(db,Date.now,()=>day)};
}
async function record(s,text){
 const r=await s.send(text);
 assert.equal(r.proposal?.confirm,'Confirm',JSON.stringify(r));
 const saved=await s.send('Confirm');
 assert.ok(saved.reference,JSON.stringify(saved));
 return saved.reference;
}
test('natural variants, exact currency, dates, merchant and safe ambiguity',()=>{
 assert.equal(amount(parseCommand('Spent 2 lakh on fuel',day).amount),20000000);
 assert.equal(Object.keys(actions).length,23);
 assert.equal(parseCommand('I spent 300 bucks on petrol.',day),undefined);
 assert.equal(parseCommand('another one',day,'Fuel').category,'Fuel');
 for(const input of ['Fuel cost me 300.','I spent 300 rupees on petrol.','Add 300 to fuel expenses.','I filled petrol for three hundred today.','pls spetn 300 on petorl']){
  const d=parseCommand(input,day);
  assert.equal(d.category.toLowerCase(),'fuel',input);
  assert.equal(amount(d.amount),30000);
 }
 assert.equal(parseCommand('Spent ₹1,20,000.75 on fuel at Shell last Monday',day).date,'2026-03-09');
 assert.equal(parseCommand('Spent ₹1,20,000.75 on fuel at Shell last Monday',day).description,'Shell');
 assert.equal(patch('Actually, it was yesterday.',day).date,'2026-03-15');
 assert.equal(patch('Make that three hundred',day).amount,'300');
 for(const q of ['spent 400 or 405','spent 1.2 lakh on fuel','spent 300 last month','maybe fuel cost me 30','spent minus ten','spent 10 yesterday last Monday'])assert.equal(parseCommand(q,day),undefined,q);
});
test('period, drill-down, single reference and session isolation',async t=>{
 const {s,db}=await fixture(t);
 const id=await record(s,'Spent 321 on fuel at Shell using Cash 2026-02-28');
 await record(s,'Fuel cost me 300 using Cash');
 await record(s,'Spent 10 on food using Cash');
 assert.match((await s.send('How much did I spend on fuel this month?')).message,/300.00/);
 assert.match((await s.send('What about last month?')).message,/321.00/);
 const detail=await s.send('Show me the transactions.');
 assert.ok(detail.message.includes(id)&&detail.message.includes('Shell'));
 const p=await s.send('Make that 350.');
 assert.equal(p.proposal.confirm,'Confirm edit transaction');
 await s.send('cancel');
 assert.equal((await s.send('reverse it')).proposal,undefined);
 assert.match((await s.send('Compare fuel and food')).message,/321.00/);
 assert.equal((await getMonthlyFinanceOverview(db,day,day)).expensesPaise,31000);
 s.reset();
 assert.match((await s.send('Show me the transactions')).message,/Which category/);
});
test('correction, same account, duplicate warning, typed confirmation and expiry',async t=>{
 const {db}=await fixture(t);let now=1;
 const s=createSession(db,()=>now,()=>day);
 await s.send('Fuel cost me 300');
 await s.send('Make that 350');
 await s.send('Actually, it was yesterday');
 const p=(await s.send('Use my cash account.')).proposal;
 assert.ok(p.lines.join().includes('350.00'));
 assert.equal((await s.input({source:'transcript',text:'Confirm'})).reference,undefined);
 assert.ok((await s.send('Confirm')).reference);
 const again=(await s.send('Add another 350 for fuel yesterday')).proposal;
 assert.match(again.lines.join(),/Possible duplicate/);
 now+=300000;
 assert.match((await s.send('Confirm')).message,/expired/);
 assert.equal((await getMonthlyFinanceOverview(db,'2026-03-15',day)).expensesPaise,35000);
});
test('saved display snapshots cannot reconstruct a proposal or execution capability',async t=>{
 const {s,db}=await fixture(t);
 const r=await s.send('Spent 40 on food using Cash');
 const state=update(empty(),{type:'answer',turn:{question:'spent 40',pending:true,proposal:r.proposal,asked:1,answered:2,response:null}});
 const text=snapshot(state);
 assert.ok(!text.includes(r.proposal.id));
 assert.match(recover(text).threads[0].turns[0].message,/inactive/);
 assert.throws(()=>recover('{"threads":[]}'));
 assert.throws(()=>recover('{'));
 assert.equal((await createSession(db).send('Confirm')).reference,undefined);
});
test('recurring evidence, estimates and sparse data',async t=>{
 const {s}=await fixture(t);
 assert.match((await s.send('Recurring expenses')).message,/No matches/);
 assert.match((await s.send('Savings projections')).message,/No active/);
 for(const date of ['2026-01-02','2026-02-03','2026-03-04'])await record(s,'Spent 90 on food at Diner using Cash '+date);
 assert.match((await s.send('Recurring expenses')).message,/Diner · 3 × ₹90.00/);
 assert.equal(pace(100,3,31),1033);
 assert.equal(pace(Number.MAX_SAFE_INTEGER,1,31),null);
 assert.equal(pace(-1,10,30),null);
});
test('measure parser, context and filtered history over 10000 rows',async t=>{
 const {db,s}=await fixture(t);
 await db.execAsync(`WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<10000)
 INSERT INTO transactions(id,account_id,category_id,type,amount_paise,occurred_at,description)
 SELECT 'bulk'||x,'a','fuel','expense',11,'2026-03-01','Fuel' FROM n`);
 const heap=process.memoryUsage().heapUsed, a=performance.now();
 for(let i=0;i<1000;i++)parseCommand('I filled petrol for three hundred today.',day);
 const b=performance.now(),r=await s.send('How much did I spend on fuel this month?'),c=performance.now();
 assert.match(r.message,/1100.00/);
 const rows=await s.send('Show me the transactions'),d=performance.now();
 assert.equal(rows.message.split('bulk').length,6);
 const summary=await s.send('spending trends'),e=performance.now();
 assert.match(summary.message,/1100.00/);
 console.log('M53 metrics',JSON.stringify({parse1000:b-a,category:c-b,list:d-c,trends:e-d,heapBefore:heap,heapAfter:process.memoryUsage().heapUsed,rss:process.memoryUsage().rss}));
});