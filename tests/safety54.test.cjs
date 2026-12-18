const test=require('node:test');
const assert=require('node:assert/strict');
const {setup}=require('../scripts/ledger-fixture.cjs');
const {createSession}=require('../src/intelligence/session.ts');
const {resolveRange,until}=require('../src/intelligence/report-range.ts');
const {getMonthlyFinanceOverview}=require('../src/core/financial-analytics.ts');
const {totals}=require('../src/core/personal.ts');
const {readCard}=require('../src/core/card-service.ts');
const {reserve,commitOnce,acknowledgeSubmission}=require('../src/core/submissions.ts');
const {snapshot,recover,eraseHistory,withClearedHistory}=require('../src/intelligence/history.ts');
const {empty,update}=require('../src/intelligence/conversation.ts');
const {exportBackup,inspectBackup,restoreBackup}=require('../src/core/recovery.ts');
const day='2024-03-06';
async function fixture(t){
 const db=await setup(t);
 await db.execAsync("UPDATE accounts SET name='Cash' WHERE id='a';INSERT INTO categories(id,type,name) VALUES('fuel','expense','Fuel'),('sal','income','Salary')");
 return {db,s:createSession(db,Date.now,()=>day)};
}
async function review(s,...words){
 let r;
 for(const text of words)r=await s.send(text);
 assert.ok(r.proposal?.confirm,JSON.stringify(r));
 return r.proposal;
}
async function save(s,...words){
 const p=await review(s,...words);
 const r=await s.send(p.confirm,'Month to date',p.id);
 assert.ok(r.reference,JSON.stringify(r));
 return r.reference;
}
const flow=db=>getMonthlyFinanceOverview(db,'2024-01-01',day);
test('H1 mixed payments require explicit valid interest before allocating principal',async t=>{
 const {s,db}=await fixture(t);
 await save(s,'I borrowed 500 from Maya','Cash');
 const q=await s.send('I repaid 210 including interest to Maya.');
 assert.equal(q.proposal.missing,'interest');
 assert.match(q.message,/210.00/);
 for(const answer of ['unsure','210','999','0','Confirm'])assert.equal((await s.send(answer)).reference,undefined);
 assert.equal((await totals(db)).owe,50000);
 const p=await review(s,'30.','Cash');
 assert.match(p.lines.join(' '),/210.00.*Principal ₹180.00.*Interest ₹30.00/);
 assert.ok((await s.send('Confirm')).reference);
 assert.equal((await totals(db)).owe,32000);
 assert.equal((await flow(db)).expensesPaise,3000);
});
test('H2 distinguish card purchases from settlement and refund with a known opening',async t=>{
 const {s,db}=await fixture(t);
 const ticket=await reserve(db,{kind:'card',input:{card:'c',action:'opening',amountPaise:50000,occurredAt:day,description:'Opening'}});
 await acknowledgeSubmission(db,{...ticket,result:await commitOnce(db,ticket)});
 assert.match((await s.send('I paid 200 on card')).message,/purchase.*refund/i);
 const q=await s.send('I paid 200 for a credit card purchase.');
 assert.equal(q.proposal.title,'Add expense');
 assert.deepEqual(q.proposal.choices.map(c=>c.label),['C']);
 const id=await save(s,'C','Food');
 assert.equal((await readCard(db,'c')).book.balance,70000);
 await save(s,'I paid 200 toward my credit card bill','C','Cash');
 assert.equal((await flow(db)).expensesPaise,20000);
 assert.equal((await readCard(db,'c')).book.balance,50000);
 await save(s,'refund 20 on card','C','record: charge:'+id);
 assert.equal((await readCard(db,'c')).book.balance,48000);
 assert.equal((await flow(db)).expensesPaise,18000);
});
test('H3 issue fresh reviews for successive edits and reject stale or unsupported corrections',async t=>{
 const {db,s}=await fixture(t);
 const old=await review(s,'Spent 50 on food using Cash.');
 const fresh=await review(s,'Actually 350.');
 assert.notEqual(fresh.id,old.id);
 assert.match(fresh.lines.join(),/350.00/);
 assert.equal((await s.send('Confirm','Month to date',old.id)).reference,undefined);
 assert.ok((await s.send('Confirm.')).reference);
 assert.equal((await s.send('Confirm')).reference,undefined);
 assert.equal((await flow(db)).expensesPaise,35000);
 const change=await review(s,'Spent 100 on food using Cash','Actually yesterday','Use B','Change category to Fuel','Actually 120.50');
 assert.match(change.lines.join(),/120.50.*2024-03-05.*B · Fuel/);
 await s.send('cancel');
 for(const text of ['Actually something else','make it different','change to 40 or 50','amount:','Actually 950?','Confirm but make it 600']){
  const p=await review(s,'Spent 50 on food using Cash');
  assert.equal((await s.send(text)).proposal?.confirm,undefined,text);
  assert.equal((await s.send('Confirm','Month to date',p.id)).reference,undefined);
  assert.equal((await s.send('Confirm')).reference,undefined);
  await s.send('cancel');
 }
 assert.equal((await flow(db)).expensesPaise,35000);
});
test('H4 one period across filter, category, summary, contextual drill and previous month',async t=>{
 const {s}=await fixture(t);
 await save(s,'Spent 70 on food at Diner using Cash 2024-02-29');
 await save(s,'Spent 55 on fuel using B 2024-02-28');
 await save(s,'Spent 90 on food at Cafe using Cash 2024-03-01');
 await save(s,'Add 150 salary received','Cash');
 const query=async(text,window)=>(await s.send(text,window)).message;
 const rows=await query('Show my transactions last month.');
 assert.match(rows,/Diner/);assert.match(rows,/55.00/);assert.doesNotMatch(rows,/Cafe|150.00/);
 assert.match(await query('How much did I spend on food?','Last month'),/70.00/);
 assert.match(await query('Show me the transactions','Last month'),/Diner/);
 assert.match(await query('How much did I spend on food this month?'),/90.00/);
 assert.match(await query('Show the previous month'),/70.00/);
 await query('Why was that unusual?');
 assert.match(await query('Show me the transactions'),/Diner/);
 const p=await review(s,'Change the amount','80');
 assert.match(p.lines.join(),/Diner.*80.00/);await s.send('cancel');
 const filtered=await query('show expense transactions category Food from Cash last month');
 assert.match(filtered,/Diner/);assert.doesNotMatch(filtered,/55.00|Cafe/);
 assert.match(await query('Show income transactions this month'),/150.00/);
 const rolling=await query('Show transactions last 7 days');
 assert.match(rolling,/Diner/);assert.doesNotMatch(rolling,/55.00/);
 const exact=await query('Show transactions from 2024-02-29 to 2024-03-01');
 assert.match(exact,/Diner/);assert.match(exact,/Cafe/);assert.doesNotMatch(exact,/150.00/);
 assert.match(await query('Show transactions last week'),/valid period/);
 assert.equal((await s.send('How much did I spend last month?')).response[0].values.Expenses,12500);
 assert.match(await query('Spending trends last month'),/125.00/);
});
test('calendar windows are civil days, including leap and year boundaries',()=>{
 const get=(q,d)=>resolveRange(q,d,'Month to date').range;
 assert.deepEqual(get('last month','2025-01-01'),{from:'2024-12-01',to:'2024-12-31'});
 assert.equal(until(get('last month',day)),'2024-03-01');
 assert.equal(get('last 7 days',day).from,'2024-02-29');
 assert.equal(get('last 7 days','2024-03-12').from,'2024-03-06');
 assert.throws(()=>get('2023-02-29',day));
 assert.throws(()=>get('2024-03-01 to 2024-02-28',day));
});
test('H5 unsupported currency cannot be dropped on commands or follow-ups',async t=>{
 const {db,s}=await fixture(t);
 for(const q of ['Spent $300 on food.','Spent 10 dollars on food.','Spent USD300 on food','Spent €12','Spent 200 GBP','Spent 300 AED on food','Spent 100 yen']){
  assert.match((await s.send(q)).message,/INR only/);
  assert.equal((await s.send('Confirm')).reference,undefined);
 }
 await review(s,'Spent 30 on food using Cash');
 await s.send('Actually $50');
 assert.equal((await s.send('Confirm')).reference,undefined);
 await save(s,'Spent INR 1,200.05 on food using Cash');
 assert.equal((await flow(db)).expensesPaise,120005);
});
test('erase, re-enable, deleted chats, restart and actual isolated ledger replacement',async t=>{
 const {s,db}=await fixture(t);
 await save(s,'Spent 30 on food using Cash');
 let value=null;
 const store={readHistory:()=>value,storeHistory:v=>{value=v;}};
 let chat=update(empty(),{type:'answer',turn:{question:'secret',asked:1,answered:2,message:'old',response:null}});
 store.storeHistory(snapshot(chat));assert.equal(recover(value).threads[0].turns.length,1);
 eraseHistory(store);chat=update(chat,{type:'erase'});assert.equal(value,null);
 store.storeHistory(snapshot(chat));assert.ok(!value.includes('secret'));
 chat=update(chat,{type:'delete'});assert.deepEqual(chat,empty());
 const incoming=await setup(t),scratch=await setup(t),image=await exportBackup(incoming,'synthetic');
 const meta=await inspectBackup(image,scratch);
 await withClearedHistory(store,()=>restoreBackup(db,image,scratch,meta.digest));
 assert.equal(value,null);assert.equal((await flow(db)).expensesPaise,0);
 await assert.rejects(withClearedHistory({readHistory:()=>'old',storeHistory:()=>{}},async()=>assert.fail('must not replace')),/clear retained/);
 assert.deepEqual(await db.getAllAsync('pragma foreign_key_check'),[]);
 assert.equal((await db.getFirstAsync('pragma integrity_check')).integrity_check,'ok');
});
test('unresolved amount on a partially edited record cannot reuse the original amount',async t=>{
 const {s,db}=await fixture(t);
 await save(s,'Spent 100 on food using Cash');
 const old=await review(s,'edit food expense','note: Lunch');
 const next=await s.send('Change the amount');
 assert.equal(next.proposal.missing,'amount');
 assert.equal(next.proposal.confirm,undefined);
 assert.equal((await s.send(old.confirm)).reference,undefined);
 assert.equal((await flow(db)).expensesPaise,10000);
 await save(s,'120');
 assert.equal((await flow(db)).expensesPaise,12000);
});
test('repeat references retain explicit merchant and account only in relevant context',async t=>{
 const {s}=await fixture(t);
 await save(s,'Spent 40 on food at Diner using Cash');
 const p=await review(s,'another one','30');
 assert.match(p.lines.join(),/Cash · Food.*Diner/);
 await s.send('cancel');
 const fresh=await s.send('Another 30 for food');
 assert.equal(fresh.proposal.missing,'account');
});
