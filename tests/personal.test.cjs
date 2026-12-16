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
const { migratePersonal } = require('../src/core/database/personal.ts');
const { post, overview, history, todayLocal, paise, totals } = require('../src/core/personal.ts');
async function fixture(t,options) {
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
  await initializeDatabase(db,options);
  con.exec("INSERT INTO accounts(id,name,type) VALUES ('a','A','cash'),('b','B','bank'),('c','C','credit')");
  return db;
}


const now = todayLocal();
const date = '2020-01-15';
const open = (key='A',side='owe') => ({ key,action:'open',side,name:'Demo',account:'a',date,principal:500000,interest:0 });
const pay = (key,version,principal,interest=0,agreement='A') => ({
  key, action:'pay',agreement,version,principal,interest,account:'b',date });
async function setup(t) {
  const db=await fixture(t);
  await migratePersonal(db);
  return db;
}
test('opening, settlement and history', async t=>{
  const db=await setup(t);
  await post(db,open());
  await post(db,pay('P',1,200000,10000));
  assert.equal((await overview(db)).owe.total,300000);
  assert.equal((await history(db,'A')).length,2);
});

const { initializeDatabase: init } = require('../src/core/database/index.ts');
const { getAccountBalances } = require('../src/core/account-balances.ts');
const { getAccountTransactionHistory } = require('../src/core/account-history.ts');
const { getMonthlyFinanceOverview: monthly } = require('../src/core/financial-analytics.ts');
const { getIncomeReport,createIncomeTarget,getIncomeTargetProgress } = require('../src/core/income-reporting.ts');
const { cashReport,csv } = require('../src/components/analytics-model.ts');
const { loadActivity,activityView,all } = require('../src/components/transaction-model.ts');
const { createBudget, getBudgetPeriodSummary, listBudgetPeriods,advanceBudgetPeriodsThrough } = require('../src/core/budget-workflows.ts');
const { createAccountTransfer } = require('../src/core/account-transfers.ts');
const count = async (db,table) => (await db.getFirstAsync('SELECT COUNT(*) n FROM '+table)).n;
const correction = (version,original,fields={}) => ({ action:'reverse',date:now,agreement:'A',reason:'Test',
  key:'fix'+version,original:original+':post',version,...fields });

test('v6 upgrade rolls back DDL and marker, retries, preserves legacy and refuses unsafe connections', async t=>{
  const db=await fixture(t);
  await db.execAsync("INSERT INTO transactions(id,account_id,type,amount_paise,description,occurred_at) VALUES('old','a','income',321,'Loan','2020-01-01')");
  const old = await db.getAllAsync('SELECT * FROM transactions');
  const original=db.runAsync;
  db.runAsync=async(sql,...args)=>{
    const r=await original(sql,...args);
    if(args[0]===7) throw Error('interrupted');
    return r;
  };
  await assert.rejects(migratePersonal(db),/interrupted/);
  assert.equal(await count(db,'schema_migrations'),6);
  assert.equal(await db.getFirstAsync("SELECT name FROM sqlite_master WHERE name LIKE 'personal_%'"),null);
  db.runAsync=original;
  await db.execAsync('PRAGMA foreign_keys=OFF');
  await assert.rejects(migratePersonal(db),/Foreign keys/);
  await init(db,{personal:true});
  await init(db,{personal:true});
  assert.equal(await count(db,'schema_migrations'),7);
  assert.deepEqual(await db.getAllAsync('SELECT * FROM transactions'),old);
  assert.equal((await monthly(db,'2020-01-01',now)).incomePaise,321);
  assert.equal(await count(db,'personal_operations'),0);
  assert.deepEqual(await db.getAllAsync('PRAGMA foreign_key_check'),[]);
  assert.equal((await db.getFirstAsync('PRAGMA integrity_check')).integrity_check,'ok');
});

test('gross movements, signed interest and cross-module totals including both directions', async t=>{
  const db=await setup(t);
  await createIncomeTarget(db,{name:'Target',periodType:'monthly',targetAmountPaise:8000,startDate:'2020-01-01'});
  const budget=await createBudget(db,{ name:'Month',periodType:'monthly',startDate:'2020-01-01',totalLimitPaise:90000 });
  await post(db,open());
  await post(db,{...open('B','lent'),party:'A',principal:300000});
  await post(db,pay('R',1,200000));
  await post(db,pay('C',1,100000,0,'B'));
  assert.deepEqual({...await totals(db)},{owe:300000,lent:200000});
  assert.equal((await monthly(db,date,date)).netPaise,0);
  await post(db,pay('I',2,0,10000));
  await post(db,pay('J',2,0,6000,'B'));
  await post(db,pay('M',3,300000,15000));
  await post(db,pay('N',3,200000,2000,'B'));
  assert.equal(await count(db,'transactions'),8);
  assert.equal(await count(db,'personal_component_events'),10);
  assert.equal((await overview(db)).parties.length,1);
  assert.deepEqual({...await totals(db)},{owe:0,lent:0});
  const s=await monthly(db,date,date);
  assert.deepEqual([s.incomePaise,s.expensesPaise,s.netPaise],[8000,25000,-17000]);
  const activity=await loadActivity(db);
  assert.equal(activityView(activity.entries,all,'').totals.net,-17000);
  assert.equal(activityView(activity.entries,{...all,type:'expense'},'').count,2);
  assert.equal((await getIncomeReport(db,date,date)).actualPaise,8000);
  assert.equal((await getIncomeTargetProgress(db,date))[0].actualAmountPaise,8000);
  const x=await cashReport(db,{label:'Custom range',from:date,to:date});
  assert.equal(x.current.total.net,-17000);
  assert.ok(csv(x,false).includes('8000,25000,-17000'));
  assert.equal((await getBudgetPeriodSummary(db,(await listBudgetPeriods(db,budget))[0].id)).overallSpentPaise,25000);
  assert.equal((await getAccountTransactionHistory(db,'b')).find(r=>r.amount_paise===315000).principal,300000);
  await createAccountTransfer(db,{sourceAccountId:'a',destinationAccountId:'b',description:'Test',occurredAt:date,amountPaise:100});
  const balances=await getAccountBalances(db);
  assert.equal(balances.find(a=>a.id==='a').current_balance_paise,199900);
  assert.equal(balances.find(a=>a.id==='b').current_balance_paise,-216900);
  assert.equal(balances.find(a=>a.id==='c').current_balance_paise,null);
  for(const table of ['savings_contributions','financial_commitments','commitment_payments','commitment_payment_allocations']) assert.equal(await count(db,table),0);
});

test('duplicate requests, stale versions, concurrent final payments, edit, archive and restore',async t=>{
  const db=await setup(t);
  await Promise.all([post(db,open()),post(db,open())]);
  await assert.rejects(post(db,{...open(),principal:1}),/different data/);
  const change={agreement:'A',date:now,version:1,key:'E',action:'edit',notes:'Note',due:now};
  await post(db,change);
  await assert.rejects(post(db,{...change,key:'F',version:2,action:'archive'}));
  await assert.rejects(post(db,pay('X',2,500001)));
  const race=await Promise.allSettled(['P','Q'].map(k=>post(db,pay(k,2,500000))));
  assert.equal(race.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(await count(db,'transactions'),2);
  await post(db,{...change,key:'U',action:'archive',version:3});
  assert.equal((await overview(db)).owe.list[0].archived,1);
  await post(db,{...change,key:'V',action:'restore',version:4});
  const row=(await overview(db)).owe.list[0];
  assert.deepEqual([row.archived,row.notes,row.due,row.outstanding],[0,'Note',now,0]);
});

test('atomic replacement after subsequent payments, signed cross-period credits, no double reversal',async t=>{
  const db=await setup(t);
  await post(db,open());
  await post(db,pay('P',1,100000,800));
  await post(db,pay('Q',2,300000));
  await assert.rejects(post(db,correction(3,'A')));
  const replace=correction(3,'P',{action:'replace',account:'a',principal:200001,interest:300});
  await assert.rejects(post(db,replace));
  assert.equal(await count(db,'transactions'),3);
  await post(db,{...replace,principal:200000});
  assert.equal((await totals(db)).owe,0);
  assert.equal((await monthly(db,date,date)).expensesPaise,800);
  assert.equal((await monthly(db,now,now)).expensesPaise,-500);
  const budget=await createBudget(db,{name:'Credit',periodType:'daily',startDate:now,totalLimitPaise:900,rolloverMode:'surplus',isRecurring:true});
  const before=await getBudgetPeriodSummary(db,(await listBudgetPeriods(db,budget))[0].id);
  assert.equal(before.overallRemainingPaise,1400);
  const next=new Date(now+'T00:00:00Z'); next.setUTCDate(next.getUTCDate()+1);
  await advanceBudgetPeriodsThrough(db,budget,next.toISOString().slice(0,10));
  assert.equal((await listBudgetPeriods(db,budget))[0].rollover_in_paise,1400);
  assert.equal((await getBudgetPeriodSummary(db,before.period.id)).overallRemainingPaise,1400);
  await assert.rejects(post(db,correction(4,'P')));
  await post(db,correction(4,'Q'));
  assert.equal((await totals(db)).owe,300000);
  assert.equal((await history(db,'A')).length,6);
});

test('invalid dates, credit, archived, amount and cross-domain protections',async t=>{
  const db=await setup(t);
  assert.equal(paise('90071992547409.91'),Number.MAX_SAFE_INTEGER);
  for(const n of ['1.123','-2','NaN','90071992547409.92']) assert.throws(()=>paise(n));
  for(const change of [{principal:1.1},{principal:0},{account:'c'},{date:'2020-02-31'},{due:'2019-10-10'}]){
    await assert.rejects(post(db,{...open(),...change}));
  }
  await post(db,open());
  await db.execAsync("UPDATE accounts SET archived_at='2020-01-02' WHERE id='b'");
  await assert.rejects(post(db,pay('X',1,10000)));
  await assert.rejects(post(db,{...pay('X',1,10000),account:'a',date:'2019-01-01'}));
  const id='personal:A:post';
  for(const sql of [
    "UPDATE transactions SET amount_paise=1",
    "DELETE FROM transactions",
    "DELETE FROM personal_operations",
    "UPDATE personal_requests SET principal=0",
    "UPDATE accounts SET type='credit' WHERE id='a'",
    "INSERT INTO savings_contributions(id,goal_id,transaction_id,amount_paise,contributed_at) VALUES('s','g','"+id+"',1,'2020-01-01')",
    "INSERT INTO commitment_payments(id,commitment_id,transaction_id,amount_paise,paid_at) VALUES('pay','loan','"+id+"',500000,'2020-01-01')"
  ]) await assert.rejects(db.execAsync(sql));
  assert.equal(await count(db,'transactions'),1);
});


test('fresh v7, reserved IDs, incomplete schemas and failure inside a gross movement',async t=>{
  const db=await fixture(t,{personal:true});
  await assert.rejects(db.execAsync("INSERT INTO transactions(id,account_id,type,amount_paise,description,occurred_at) VALUES('personal:fake','a','income',5,'Demo','2020-01-01')"),/Missing personal operation/);
  await db.execAsync("CREATE TRIGGER fail BEFORE INSERT ON transactions BEGIN SELECT RAISE(ABORT,'injected'); END");
  await assert.rejects(post(db,open()),/injected/);
  for(const table of ['transactions','personal_requests','personal_operations','personal_revisions','personal_parties','personal_agreements']){
    assert.equal(await count(db,table),0);
  }
  await db.execAsync('DROP TRIGGER fail');
  await post(db,open());
  await assert.rejects(post(db,{...open('B'),principal:Number.MAX_SAFE_INTEGER}),/safe integer/);
  assert.equal(await count(db,'transactions'),1);
  await db.execAsync('DROP TRIGGER personal_movement');
  await assert.rejects(init(db,{personal:true}),/Missing personal_movement/);
});

test('interest correction on a settled receivable posts a signed income adjustment today',async t=>{
  const db=await setup(t);
  await post(db,open('A','lent'));
  await post(db,{...pay('I',1,0,6000),date:'2020-02-01'});
  await assert.rejects(post(db,pay('S',2,500000)),/later payment/);
  await post(db,{...pay('S',2,500000),date:'2020-03-01'});
  await post(db,correction(3,'I',{action:'replace',principal:0,interest:1000,account:'b'}));
  assert.equal((await totals(db)).lent,0);
  assert.equal((await getIncomeReport(db,now,now)).actualPaise,-5000);
  assert.equal((await monthly(db,'2020-02-01','2020-02-01')).incomePaise,6000);
  const report=await cashReport(db,{label:'Custom range',from:now,to:now});
  assert.equal(report.current.total.income,-5000);
  assert.ok(csv(report,false).includes('-5000'));
  assert.equal((await getAccountBalances(db)).find(a=>a.id==='b').current_balance_paise,501000);
});

test('v7 formal EMI allocation and savings remain independent from personal postings',async t=>{
  const db=await setup(t);
  const {createCommitment, details, reviewPayment}=require('../src/components/commitment-model.ts');
  const {createSavingsGoal,recordSavingsContribution}=require('../src/core/savings-goals.ts');
  const today='2090-01-31';
  const id=await createCommitment(db,{name:'Vehicle',provider:'',notes:'',kind:'emi',frequency:'monthly',
    start:'2090-01-01',due:today,end:'',tracked:true,amount:'510',principal:'1000',months:'2',rate:'12',method:'flat'});
  const emi=reviewPayment(await details(db,id),{amount:'510',date:today,accountId:'a',categoryId:'cat_food',override:'',notes:'Test'});
  await Promise.all([emi.save(db),post(db,open())]);
  const goalId=await createSavingsGoal(db,{name:'Test',targetAmountPaise:500,startDate:'2090-01-01'});
  await recordSavingsContribution(db,{goalId,amountPaise:123,contributedAt:today});
  assert.equal(await count(db,'transactions'),2);
  assert.equal((await monthly(db,today,today)).expensesPaise,1000);
  assert.equal((await totals(db)).owe,500000);
  assert.equal(await count(db,'commitment_payments'),1);
  await assert.rejects(db.execAsync("UPDATE commitment_payments SET transaction_id='personal:A:post'"),/already linked/);
  await assert.rejects(db.execAsync("UPDATE savings_contributions SET transaction_id='personal:A:post'"),/already linked/);
});

test('history pages remain bounded, ordered and disjoint on same-day entries',async t=>{
  const db=await setup(t);
  await post(db,open());
  for(let i=1;i<=150;i++) await post(db,pay('P'+i,i,1));
  const rows=await history(db,'A');
  assert.equal(rows.length,10);
  assert.equal(rows[0].request_id,'P150');
  assert.equal((await history(db,'A',10))[0].request_id,'P140');
  assert.equal((await overview(db)).recent.length,4);
  assert.equal((await totals(db)).owe,499850);
});
