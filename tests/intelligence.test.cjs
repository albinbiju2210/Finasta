const test=require('node:test');
const assert=require('node:assert/strict');
const {setup,open,pay,date}=require('../scripts/ledger-fixture.cjs');
const {withRegistry}=require('../src/intelligence/registry.ts');
const {localAssistant,cloud}=require('../src/intelligence/assistant.ts');
const {recognize,questions,context}=require('../src/intelligence/context.ts');
const {insights,validate}=require('../src/intelligence/insights.ts');
const {empty,update}=require('../src/intelligence/conversation.ts');
const {windowFor,previous}=require('../src/intelligence/period.ts');
const {createTransaction}=require('../src/core/transaction-service.ts');
const {post}=require('../src/core/personal.ts');
const {createBudget}=require('../src/core/budget-workflows.ts');
const {createAccountTransfer}=require('../src/core/account-transfers.ts');
const {createSavingsGoal}=require('../src/core/savings-goals.ts');
const {reserve,commitOnce,acknowledgeSubmission,outstanding}=require('../src/core/submissions.ts');
const {getMonthlyFinanceOverview}=require('../src/core/financial-analytics.ts');
const {exportBackup,inspectBackup,restoreBackup}=require('../src/core/recovery.ts');
const {createCommitment,reviewPayment,details}=require('../src/components/commitment-model.ts');
const range={from:'2020-01-01',to:date};
const ask=(db,intent)=>withRegistry(db,date,r=>context(r,intent,range,date));
const spend=(db,amountPaise,occurredAt=date,accountId='a')=>createTransaction(db,{
  amountPaise,occurredAt,accountId,type:'expense',categoryId:'cat_food',description:'PRIVATE',notes:'SECRET'
});

test('assistant capabilities reject arbitrary queries, inherited names, extra fields and stale access',async t=>{
  const db=await setup(t);
  let saved;
  await withRegistry(db,date,async tools=>{
    saved=tools;
    assert.deepEqual(Object.keys(tools),['read']);
    assert.ok(Object.isFrozen(tools));
    for(const key of ['__proto__','constructor','runAsync','DELETE FROM accounts','transfer',null])
      await assert.rejects(tools.read(key,range));
    for(const p of [null,{...range,sql:'SELECT 1'},{...range,from:'2020-01-16'},{...range,to:'2020-02-30'},
      {...range,to:'2020-01-16'},{...range,from:'2000-01-01'}])
      await assert.rejects(tools.read('flow',p));
  });
  await assert.rejects(saved.read('accounts',range));
});

test('all nine question paths work with SQLite query_only and never advance a stale budget',async t=>{
  const db=await setup(t);
  await createBudget(db,{name:'Old',periodType:'monthly',startDate:'2019-11-01',totalLimitPaise:1000});
  await db.execAsync('PRAGMA query_only=ON');
  await assert.rejects(db.runAsync('DELETE FROM transactions'));
  const before=await db.getFirstAsync('SELECT total_changes() n');
  for(const [intent,phrase] of Object.entries(questions)){
    assert.equal(recognize(phrase),intent);
    const result=insights(await ask(db,intent));
    assert.ok(result.length);
    if(intent==='budgets') assert.match(result[0].description,/unavailable/);
  }
  assert.deepEqual(await db.getFirstAsync('SELECT total_changes() n'),before);
  assert.deepEqual(await db.getAllAsync('PRAGMA foreign_key_check'),[]);
  assert.equal((await db.getFirstAsync('PRAGMA integrity_check')).integrity_check,'ok');
});

test('empty activity and unknown card liability are distinct from zero',async t=>{
  const db=await setup(t);
  assert.equal(insights(await ask(db,'cards'))[0].values.Outstanding,null);
  assert.equal(insights(await ask(db,'accounts'))[0].values.Available,0);
  assert.equal(insights(await ask(db,'summary'))[0].title,'No reportable activity');
  await db.execAsync('DELETE FROM accounts');
  assert.equal(insights(await ask(db,'accounts'))[0].values.Available,null);
});

test('previous equal length range, leap day, inclusive boundaries and evidence threshold',async t=>{
  const feb={from:'2024-02-01',to:'2024-02-29'};
  assert.deepEqual(windowFor('2024-03-01','Last month'),feb);
  assert.deepEqual(previous(feb),{from:'2024-01-03',to:'2024-01-31'});
  const db=await setup(t);
  await spend(db,100,'2019-12-31');
  await spend(db,124,range.from);
  assert.equal(insights(await ask(db,'spending'))[1].priority,'normal');
  await spend(db,1);
  const result=insights(await ask(db,'spending'));
  assert.equal(result[1].priority,'attention');
  assert.equal(result[0].values.Expenses,125);
  assert.doesNotMatch(JSON.stringify(result),/SECRET|PRIVATE/);
});

test('personal principal and transfers are excluded, interest is spending and goals are tracking only',async t=>{
  const db=await setup(t);
  await post(db,open());
  await post(db,pay('pay',1,30000,400));
  await createAccountTransfer(db,{sourceAccountId:'a',destinationAccountId:'b',amountPaise:500,occurredAt:date,description:'Test'});
  await createSavingsGoal(db,{name:'Trip',targetAmountPaise:2000,initialPaise:500,startDate:date});
  const {flow}=await ask(db,'summary');
  assert.deepEqual([flow.income,flow.expenses,flow.net],[0,400,-400]);
  assert.equal((await ask(db,'accounts')).accounts.available,469600);
  assert.equal((await ask(db,'personal')).personal.owe,470000);
  assert.equal((await ask(db,'savings')).savings[0].savedPaise,500);
});

test('card purchase, refund and settlement use classified results and liability once',async t=>{
  const db=await setup(t);
  const card=async(action,amountPaise,extra={})=>{await commitOnce(db,await reserve(db,{kind:'card',input:{
    action,amountPaise,card:'c',occurredAt:date,description:'Test',...extra}}));
    await acknowledgeSubmission(db,await outstanding(db,'card','c'));
  };
  await card('opening',100);
  await spend(db,500,date,'c');
  const original=(await db.getFirstAsync("SELECT id FROM card_events WHERE kind='purchase'")).id;
  await card('refund',100,{original});
  await card('payment',200,{funding:'b'});
  const {flow}=await ask(db,'summary');
  assert.deepEqual([flow.income,flow.expenses],[0,400]);
  assert.equal(insights(await ask(db,'cards'))[0].values.Outstanding,300);
});

test('budget warning at 80 percent and loan principal separate from interest',async t=>{
  const db=await setup(t);
  await createBudget(db,{name:'Jan',periodType:'monthly',startDate:range.from,totalLimitPaise:1000});
  await spend(db,800);
  assert.equal(insights(await ask(db,'budgets'))[0].priority,'attention');
  const id=await createCommitment(db,{name:'Auto',provider:'Test',kind:'emi',frequency:'monthly',
    start:range.from,due:date,end:'',tracked:true,amount:'510',principal:'1000',months:'2',rate:'12',method:'flat',notes:''});
  assert.equal((await ask(db,'upcoming')).upcoming.items[0].scheduled,51000);
  await reviewPayment(await details(db,id),{amount:'525',date,accountId:'a',categoryId:'cat_food',override:'',notes:''}).save(db);
  assert.equal((await ask(db,'loans')).loans.outstandingPrincipalPaise,50000);
  assert.equal((await ask(db,'summary')).flow.expenses,1800);
});

test('large fixture returns compact aggregates consistent with Home',async t=>{
  const db=await setup(t);
  await db.execAsync(`WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<10000)
    INSERT INTO transactions(id,account_id,category_id,type,amount_paise,occurred_at,description)
    SELECT 'bulk'||x,'a','cat_food','expense',11,'2020-01-15','PRIVATE' FROM n`);
  const result=await ask(db,'spending');
  assert.equal(result.flow.expenses,110000);
  assert.equal(result.flow.expenses,(await getMonthlyFinanceOverview(db,range.from,date)).expensesPaise);
  assert.ok(JSON.stringify(result).length<1000);
});

test('disabled cloud, unsupported intents and malformed answers fail closed',async()=>{
  assert.equal(cloud.available,false);
  await assert.rejects(cloud.classify('summary'));
  const assistant=localAssistant(new Proxy({}, {get(){throw Error('Unexpected access');}}));
  assert.equal(await assistant.answer('pay my loan','Month to date'),null);
  await assert.rejects(assistant.answer('x'.repeat(181),'Month to date'));
  for(const amount of [1.5,NaN,Infinity,'100',Number.MAX_SAFE_INTEGER+1])
    assert.throws(()=>validate([{title:'x',description:'x',period:range,priority:'normal',source:'flow',values:{amount}}]));
  assert.throws(()=>validate([]));
});

test('session chats have bounded message retention, switching and deletion',()=>{
  let state=empty();
  for(let i=0;i<12;i++)state=update(state,{type:'answer',turn:{asked:i,answered:i,question:'test',response:null}});
  state=update(state,{type:'new'});
  assert.equal(state.threads[1].turns.length,10);
  state=update(state,{type:'select',id:1});
  state=update(state,{type:'delete'});
  assert.deepEqual(state.threads,[{id:2,turns:[]}]);
  assert.deepEqual(update(state,{type:'delete'}),empty());
});

test('reading insights leaves v8 backup unchanged and restored summaries agree',async t=>{
  const db=await setup(t),scratch=await setup(t),dest=await setup(t);
  await spend(db,500);
  const before=await exportBackup(db,'test');
  const result=await ask(db,'summary');
  const after=await exportBackup(db,'test');
  assert.deepEqual(JSON.parse(before).image.tables,JSON.parse(after).image.tables);
  const meta=await inspectBackup(after,scratch);
  await restoreBackup(dest,after,scratch,meta.digest);
  assert.deepEqual(await ask(dest,'summary'),result);
});
