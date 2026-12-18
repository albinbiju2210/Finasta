const test=require('node:test');
const assert=require('node:assert/strict');
const {setup}=require('../scripts/ledger-fixture.cjs');
const {createSession}=require('../src/intelligence/session.ts');
const {parseCommand,amount,patch}=require('../src/intelligence/commands.ts');
const {todayLocal}=require('../src/core/personal.ts');
const {shift}=require('../src/intelligence/period.ts');
const {loadActivity}=require('../src/components/transaction-model.ts');
const {getAccountBalances}=require('../src/core/account-balances.ts');
const {getMonthlyFinanceOverview}=require('../src/core/financial-analytics.ts');
const {listSavingsGoals}=require('../src/core/savings-goals.ts');
const {createCommitment,details}=require('../src/components/commitment-model.ts');
const {reserve,commitOnce,outstanding,acknowledgeSubmission}=require('../src/core/submissions.ts');
const {readCard}=require('../src/core/card-service.ts');
const {exportBackup,inspectBackup,restoreBackup}=require('../src/core/recovery.ts');
const day=todayLocal(),yesterday=shift(day,-1);
const flow=db=>getMonthlyFinanceOverview(db,yesterday,day);
const entries=async db=>(await loadActivity(db)).entries;
async function fixture(t){
  const db=await setup(t);
  await db.execAsync("UPDATE accounts SET name='Cash' WHERE id='a';UPDATE accounts SET name='Bank' WHERE id='b';INSERT INTO categories(id,type,name) VALUES('sal','income','Salary'),('fuel','expense','Fuel')");
  return {db,s:createSession(db)};
}
async function ready(s,...steps){
  let result;
  for(const text of steps)result=await s.send(text);
  assert.ok(result.proposal?.confirm,JSON.stringify(result));
  return result.proposal;
}
async function save(s,...steps){
  const p=await ready(s,...steps);
  const r=await s.send(p.confirm,'Month to date',p.id);
  assert.ok(r.reference,JSON.stringify(r));
  return r.reference;
}

test('local commands recognize INR, categories, corrections, dates and common typos',()=>{
  for(const phrase of ['Spent ₹300 on fuel.','300 for fuel','Add 300 fuel expence','Spnt 300 on fuel'])
    assert.equal(parseCommand(phrase,day).category,'fuel');
  assert.equal(amount('₹1,50,000.09'),15000009);
  for(const raw of ['100.009','1,2','-1','5e3','9007199254740992','0'])assert.equal(amount(raw),null);
  assert.equal(parseCommand("Change yesterday's fuel expense to ₹350.",day).on,yesterday);
  assert.equal(patch('No, it was yesterday.',day).date,yesterday);
  assert.equal(patch('Use my cash account instead.',day).account,'cash');
  for(const phrase of ['300','If I spent 300','Add 300 or 500 expense','Spent 20 and 30','Spent -4','Spent 1.111 on food','Should I borrow 500?'])
    assert.equal(parseCommand(phrase,day),undefined);
});

test('expense preview, follow-up edits, question, stale button and concurrent confirmation',async t=>{
  const {db,s}=await fixture(t);
  const start=await s.send('Add ₹500 food expense.');
  assert.equal(start.proposal.missing,'account');
  const p=await ready(s,'Make it ₹450 and use cash.','note: Lunch','method: UPI');
  assert.equal((await s.send('balance')).proposal.id,p.id);
  assert.equal((await s.send('confirm','Month to date',start.proposal.id)).reference,undefined);
  assert.equal((await entries(db)).length,0);
  const results=await Promise.all([s.send('Confirm.'),s.send('Confirm')]);
  assert.equal(results.filter(r=>r.reference).length,1);
  await s.send('Confirm');
  const rows=await entries(db);
  assert.equal(rows.length,1);
  assert.deepEqual([rows[0].amount_paise,rows[0].notes,rows[0].payment_method],[45000,'Lunch','UPI']);
});

test('session cancellation, expiry, reset and process restart abandon pending proposals',async t=>{
  const {db}=await fixture(t);
  let now=1;
  const s=createSession(db,()=>now);
  for(const event of ['cancel','expire','reset','restart']){
    const p=await ready(s,'Spent ₹300 on fuel.','Cash');
    if(event==='cancel')await s.send('Cancel');
    if(event==='expire')now+=300001;
    if(event==='reset')s.reset();
    const current=event==='restart'?createSession(db):s;
    assert.equal((await current.send('Confirm','Month to date',p.id)).reference,undefined);
  }
  assert.equal((await entries(db)).length,0);
});

test('income, search, expense correction and reversal retain journal and require specific confirmation',async t=>{
  const {db,s}=await fixture(t);
  await save(s,'Add ₹1,500 salary received.','Bank');
  const id=await save(s,'Spent ₹300 on fuel.','Cash','No, it was yesterday.');
  const p=await ready(s,"Change yesterday's fuel expense to ₹350.");
  assert.equal(p.level,'C');
  assert.equal((await s.send('Confirm')).reference,undefined);
  assert.equal((await flow(db)).expensesPaise,30000);
  assert.equal((await s.send(p.confirm)).reference,id);
  assert.match((await s.send('Show my last five transactions')).message,/350.00/);
  assert.match((await s.send('Find fuel')).message,/fuel/i);
  await save(s,'Delete the duplicate transaction.','record: '+id);
  assert.equal((await flow(db)).expensesPaise,0);
  assert.equal((await flow(db)).incomePaise,150000);
  assert.equal((await db.getFirstAsync("SELECT count(*) n FROM change_logs WHERE entity_id=?",id)).n,3);
});

test('category lookup followed by add another proposes a new entry only',async t=>{
  const {db,s}=await fixture(t);
  await save(s,'spent 100 on food','Cash');
  assert.match((await s.send('How much did I spend on food this month?')).message,/100.00/);
  const p=await ready(s,'Add another ₹200.','Bank');
  assert.equal((await entries(db)).length,1);
  await s.send(p.confirm);
  assert.equal((await entries(db)).length,2);
});

test('transfers replace and void through native history, never inflating flows',async t=>{
  const {db,s}=await fixture(t);
  const id=await save(s,'Transfer ₹2,000 from Bank to Cash.','yesterday');
  assert.match((await s.send("Show yesterday's transfers.")).message,/2000.00/);
  const next=await save(s,'Correct transfer to 1800','record: '+id);
  assert.notEqual(next,id);
  await save(s,'Reverse transfer','record: '+next);
  assert.equal((await flow(db)).expensesPaise,0);
  assert.equal((await flow(db)).incomePaise,0);
  assert.equal((await getAccountBalances(db)).find(a=>a.id==='a').current_balance_paise,0);
});

test('budgets and current category allocations use existing rollover services',async t=>{
  const {s}=await fixture(t);
  await save(s,'Create monthly budget Main 5000');
  await save(s,'Set my food budget to ₹4,000 this month.');
  await save(s,'Set food budget to 3500');
  await save(s,'Change overall Main budget limit to 6000');
  await save(s,'spent 500 on food','Cash');
  assert.match((await s.send('How much of my food budget is left?')).message,/3000.00/);
});

test('savings contribution, correction and withdrawal never post a cash movement',async t=>{
  const {db,s}=await fixture(t);
  await save(s,'Create a savings goal of ₹25,000.','Emergency');
  const id=await save(s,'Add ₹500 to my emergency savings.');
  await save(s,'Correct contribution to 400','Emergency','record: '+id);
  await save(s,'Withdraw 100 from Emergency savings');
  assert.equal((await listSavingsGoals(db))[0].contributed_paise,30000);
  assert.equal((await entries(db)).length,0);
});

test('borrowing, lending and split collections do not report principal as earnings or costs',async t=>{
  const {db,s}=await fixture(t);
  assert.equal((await s.send('Sarath returned ₹255.')).proposal,undefined);
  await save(s,'I borrowed ₹5,000.','Joshua','Bank');
  await save(s,'I lent 500 to Sarath','Cash');
  await save(s,'Sarath returned ₹255.','Bank','5');
  await save(s,'I repaid 200 to Joshua','Bank','20');
  const f=await flow(db);
  assert.deepEqual([f.incomePaise,f.expensesPaise],[500,2000]);
  const totals=require('../src/core/personal.ts').totals;
  assert.deepEqual({...await totals(db)},{owe:482000,lent:25000});
});

test('EMI preview equals the committed schedule split and reports excess',async t=>{
  const {db,s}=await fixture(t);
  const id=await createCommitment(db,{name:'Bike',provider:'Test',notes:'',kind:'emi',frequency:'monthly',
    start:day,due:day,end:'',tracked:true,amount:'510',principal:'1000',months:'2',rate:'12',method:'flat'});
  const p=await ready(s,'I paid 525 for my bike EMI.','Bank','Food');
  assert.match(p.lines.join(' '),/Principal ₹500.00.*Interest ₹10.00.*Unapplied ₹15.00/);
  assert.ok((await s.send('confirm')).reference);
  assert.equal((await details(db,id)).payments.length,1);
  assert.equal((await flow(db)).expensesPaise,1000);
  assert.match((await s.send('show excess')).message,/15.00/);
});

test('credit purchase and refund reduce spending once, settlement stays separate',async t=>{
  const {db,s}=await fixture(t);
  const ticket=await reserve(db,{kind:'card',input:{card:'c',action:'opening',amountPaise:0,occurredAt:day,description:'Opening'}});
  const result=await commitOnce(db,ticket);
  await acknowledgeSubmission(db,{...ticket,result});
  const id=await save(s,'spent 500 on food','C');
  await save(s,'refund 100 on card','C','record: charge:'+id);
  await save(s,'I paid ₹200 towards my credit card.','C','Cash');
  assert.equal((await readCard(db,'c')).book.balance,20000);
  const f=await flow(db);
  assert.deepEqual([f.expensesPaise,f.incomePaise],[40000,0]);
});

test('stale target and write failure close the proposal and roll back submission tickets',async t=>{
  const {db,s}=await fixture(t);
  const p=await ready(s,'Spent 300 on food','Cash');
  await db.runAsync("UPDATE accounts SET name='Renamed' WHERE id='a'");
  assert.equal((await s.send(p.confirm)).reference,undefined);
  await ready(s,'Spent 300 on food','Bank');
  await db.execAsync('PRAGMA query_only=ON');
  assert.equal((await s.send('confirm')).reference,undefined);
  await db.execAsync('PRAGMA query_only=OFF');
  assert.equal((await s.send('confirm')).reference,undefined);
  assert.equal((await entries(db)).length,0);
  assert.equal(await outstanding(db,'entry'),null);
});

test('assistant changes survive v8 backup and restore with no pending conversation',async t=>{
  const {db,s}=await fixture(t);
  await save(s,'Spent 300 on food','Cash');
  await ready(s,'Spent 100 on food','Bank');
  const image=await exportBackup(db,'test'),scratch=await setup(t),dest=await setup(t);
  const meta=await inspectBackup(image,scratch);
  await restoreBackup(dest,image,scratch,meta.digest);
  assert.equal((await createSession(dest).send('confirm')).reference,undefined);
  assert.equal((await flow(dest)).expensesPaise,30000);
  assert.equal((await dest.getFirstAsync('PRAGMA integrity_check')).integrity_check,'ok');
  assert.deepEqual(await dest.getAllAsync('PRAGMA foreign_key_check'),[]);
});

test('ambiguous matches require selection and a question cannot confirm a reverse',async t=>{
  const {db,s}=await fixture(t);
  const first=await save(s,'Spent 50 on fuel','Cash');
  await save(s,'Spent 60 on fuel','Bank');
  const r=await s.send('Reverse fuel expense');
  assert.equal(r.proposal.missing,'record');
  assert.equal(r.proposal.choices.length,2);
  const p=await ready(s,'record: '+first);
  assert.equal((await s.send(p.confirm+'?')).reference,undefined);
  assert.equal((await entries(db)).length,2);
  await s.send('cancel');
  assert.equal((await s.send(p.confirm)).reference,undefined);
});

test('closed budget blocks backdating, edits and reversal of protected spending',async t=>{
  const {db,s}=await fixture(t);
  const {createBudget,advanceBudgetPeriodsThrough}=require('../src/core/budget-workflows.ts');
  const prior=shift(day.slice(0,8)+'01',-1);
  const id=await save(s,'Spent 50 on fuel','Cash','date: '+prior);
  const b=await createBudget(db,{name:'Past',startDate:prior.slice(0,8)+'01',periodType:'monthly',totalLimitPaise:50000});
  await advanceBudgetPeriodsThrough(db,b,day);
  for(const cmd of ['reverse fuel expense','change fuel expense to 20']){
    const r=await s.send(cmd);
    assert.match(r.message,/closed budget/);
    assert.equal(r.proposal,undefined);
  }
  await ready(s,'Spent 60 on food','Bank');
  assert.match((await s.send('date: '+prior)).message,/closed budget/);
  assert.deepEqual((await entries(db)).map(e=>e.id),[id]);
});

test('a queued confirmation invalidated by session exit cannot post',async t=>{
  const {db,s}=await fixture(t);
  await ready(s,'Spent 300 on food','Bank');
  const result=s.send('confirm');s.reset();
  assert.equal((await result).reference,undefined);
  assert.equal((await entries(db)).length,0);
});

test('invalid instructions do not become income or ordinary spending',async t=>{
  const {s,db}=await fixture(t);
  for(const text of ['I received 100 principal','I paid 200 for a loan','I received 300 cashback',
    'Spent .50 on food','I received 200 interest','I spent 500 if possible','Spent 2.999 on food']){
    assert.equal((await s.send(text)).proposal,undefined,text);
  }
  assert.equal((await entries(db)).length,0);
});

test('statement closing has no cash effect and card reversals require an intact event and specific consent',async t=>{
  const {db,s}=await fixture(t);
  const id=await save(s,'Spent 100 on fuel','C');
  const before=await flow(db);
  await save(s,'record card statement','C','due: '+shift(day,10));
  assert.deepEqual(await flow(db),before);
  assert.match((await s.send('show card statements')).message,/Unknown/);
  const p=await ready(s,'reverse card purchase','C','record: charge:'+id);
  assert.equal((await s.send('confirm')).reference,undefined);
  assert.ok((await s.send(p.confirm)).reference);
  assert.equal((await flow(db)).expensesPaise,0);
});

test('interest-only collection needs an agreement and cannot create ordinary salary',async t=>{
  const {s,db}=await fixture(t);
  await save(s,'I lent 1000 to Maya','Cash');
  const req=await s.send('I received ₹100 interest from my lent money.');
  assert.equal(req.proposal.missing,'record');
  await save(s,'record: '+req.proposal.choices[0].value,'Bank');
  assert.equal((await flow(db)).incomePaise,10000);
  assert.equal((await require('../src/core/personal.ts').totals(db)).lent,100000);
});

test('ordinary edit preserves reference, amount and account while correcting method and note',async t=>{
  const {s,db}=await fixture(t);
  const id=await save(s,'spent 100 on food','Bank');
  await save(s,'edit food expense','note: Cafe','method: UPI');
  const row=(await entries(db))[0];
  assert.equal(row.id,id);
  assert.equal(row.notes,'Cafe');
  assert.equal(row.payment_method,'UPI');
  assert.equal(row.amount_paise,10000);
  const p=await s.send('edit food expense');
  assert.equal(p.proposal.missing,'amount');
  assert.equal((await s.send('Use my cash account instead.')).proposal.level,'C');
  await s.send('cancel');
  assert.equal((await entries(db))[0].account_id,'b');
});
