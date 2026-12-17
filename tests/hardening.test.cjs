const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {adapter,fixture,setup,now,date,open,pay}=require('../scripts/ledger-fixture.cjs');
const {diagnose}=require('../src/core/database/personal.ts');
const {post,overview,history,totals,prepareCommand}=require('../src/core/personal.ts');
const {reserve,pending,resume,acknowledge}=require('../src/core/pending.ts');
const {transaction}=require('../src/core/database/ownership.ts');
const {createAccount}=require('../src/core/create-account.ts');
const {createIncomePlan}=require('../src/core/income-plans.ts');
const {saveEntry,removeEntry}=require('../src/components/transaction-model.ts');
const {progressWidth}=require('../src/components/analytics-model.ts');
const { initializeDatabase: init } = require('../src/core/database/index.ts');
const { getAccountBalances } = require('../src/core/account-balances.ts');
const { getAccountTransactionHistory } = require('../src/core/account-history.ts');
const { getMonthlyFinanceOverview: monthly } = require('../src/core/financial-analytics.ts');
const { getIncomeReport } = require('../src/core/income-reporting.ts');
const { cashReport,csv } = require('../src/components/analytics-model.ts');
const { loadActivity,activityView,all } = require('../src/components/transaction-model.ts');
const { createBudget, getBudgetPeriodSummary, listBudgetPeriods,advanceBudgetPeriodsThrough } = require('../src/core/budget-workflows.ts');
const { createAccountTransfer } = require('../src/core/account-transfers.ts');
const count = async (db,table) => (await db.getFirstAsync('SELECT COUNT(*) n FROM '+table)).n;
const correction = (version,original,fields={}) => ({ action:'reverse',date:now,agreement:'A',reason:'Test',
  key:'fix'+version,original:original+':post',version,...fields });

const running=async db=>(await db.getAllAsync('SELECT balance FROM personal_running ORDER BY day,expected_version, id DESC')).map(x=>x.balance);
const snapshot=async db=>Promise.all(['personal_operations','transactions','personal_requests','personal_revisions'].map(table=>db.getAllAsync('SELECT * FROM '+table+' ORDER BY rowid')));
async function rejected(db,command,reason){
  const before=await snapshot(db);
  await assert.rejects(post(db,command),reason);
  assert.deepEqual(await snapshot(db),before);
}
for (const side of ['owe','lent']) {
 test(side+' cannot backdate across reversal, even a partial payment',async t=>{
  const db=await setup(t);
  await post(db,open('A',side));
  await post(db,pay('P',1,500000,100));
  await post(db,correction(2,'P'));
  for(const amount of [1,500000]){
    await rejected(db,{...pay('X',3,amount),date:'2020-01-16'},/historical principal negative/);
  }
  assert.deepEqual(await running(db),[500000,0,500000]);
  assert.equal((await totals(db))[side],500000);
  await post(db,{...pay('S',3,500000),date:now});
  assert.deepEqual(await running(db),[500000,0,500000,0]);
  assert.equal((await totals(db))[side],0);
 });
 test(side+' chained replacements, subsequent payments and same-day ordering',async t=>{
  const db=await setup(t);
  await post(db,open('A',side));
  await post(db,pay('P',1,200000));
  await post(db,pay('Q',2,250000));
  const replace=correction(3,'P',{action:'replace',account:'a',principal:100000,interest:5});
  await post(db,replace);
  await rejected(db,pay('Z',4,90000),/historical principal negative/);
  await post(db,{...replace,key:'next',original:'fix3:replacement',version:4,principal:50000});
  await post(db,{...pay('S',5,200000),date:now});
  assert.deepEqual(await running(db),[500000,300000,50000,250000,150000,250000,200000,0]);
  assert.equal((await totals(db))[side],0);
  assert.equal((await diagnose(db)).ok,true);
 });
}

test('opening identity survives replacement, reversal and different accounts',async t=>{
 const db=await setup(t);
 await post(db,open());
 await post(db,correction(1,'A',{action:'replace',principal:600000,interest:0,account:'b'}));
 await rejected(db,correction(2,'A'),/already reversed/);
 await post(db,correction(2,'A',{original:'fix1:replacement',action:'replace',principal:400000,interest:0,account:'a'}));
 await post(db,{...pay('P',3,100000),date:now});
 const a=(await overview(db)).owe.list[0];
 assert.deepEqual([a.first_day,a.first_amount,a.corrected_day,a.original,a.outstanding],[date,500000,now,400000,300000]);
 assert.equal((await history(db,'A')).length,6);
 await post(db,open('B'));
 await post(db,{...correction(1,'B'),key:'undo',agreement:'B'});
 const b=(await overview(db)).owe.list.find(r=>r.id==='B');
 assert.deepEqual([b.first_amount,b.original,b.outstanding],[500000,0,0]);
});

test('correction date checked by both service and SQLite',async t=>{
 const db=await setup(t);
 await post(db,open());
 for(const extra of [{},{action:'replace',principal:1,interest:0,account:'a'}]){
   const c={...correction(1,'A',extra),date:'2020-01-20'};
   await rejected(db,c,/today/);
   const row=prepareCommand(c);
   await assert.rejects(db.runAsync('INSERT INTO personal_requests('+Object.keys(row).join(',')+') VALUES('+Object.keys(row).map(()=>'?').join(',')+')',...Object.values(row)),/local date today/);
   assert.equal(await count(db,'transactions'),1);
 }
});

test('pending receipt survives reopen before and after commit and allows intentional duplicates',async t=>{
 const db=await setup(t);
 assert.equal(await pending(db),null);
 await reserve(db,open());
 await init(db);
 assert.equal((await pending(db)).committed,null);
 await db.execAsync("CREATE TRIGGER interrupted BEFORE INSERT ON transactions BEGIN SELECT RAISE(ABORT,'interrupted'); END");
 await assert.rejects(resume(db,'A'),/interrupted/);
 assert.equal(await count(db,'transactions'),0);
 await db.execAsync('DROP TRIGGER interrupted');
 await init(db);
 await resume(db,'A');
 await init(db);
 const receipt=await pending(db);
 assert.deepEqual([receipt.id,receipt.committed,receipt.operation],['A','A','A:post']);
 await assert.rejects(acknowledge(db,'A',false),/Confirmation changed/);
 await assert.rejects(reserve(db,open('B')),/previous confirmation/);
 await resume(db,'A');
 assert.equal(await count(db,'transactions'),1);
 await acknowledge(db,'A',true);
 await reserve(db,open('B'));
 await resume(db,'B');
 await acknowledge(db,'B',true);
 await reserve(db,open('C'));
 await acknowledge(db,'C',false);
 await assert.rejects(resume(db,'C'),/Confirmation changed/);
 assert.equal(await count(db,'transactions'),2);
 assert.equal(await pending(db),null);
});

test('schema-aware reports reject wrapped, initializing, damaged and failed handles',async t=>{
 const db=await fixture(t);
 assert.equal((await monthly(db,date,date)).netPaise,0);
 const initPromise=init(db);
 await assert.rejects(monthly(db,date,date),/initialization/);
 await initPromise;
 await post(db,open());
 assert.equal((await monthly(db,date,date)).incomePaise,0);
 for(const handle of [{...db},new Proxy(db,{})]){
   for(const read of [()=>monthly(handle,date,date),()=>loadActivity(handle),()=>getIncomeReport(handle,date,date),()=>getAccountTransactionHistory(handle,'a')]){
     await assert.rejects(read(),/Unverified reporting schema/);
   }
 }
 await db.execAsync('DROP VIEW personal_report_entries');
 await assert.rejects(monthly(db,date,date),/missing classification view/);
 await assert.rejects(init(db),/Missing personal_report_entries/);
 await assert.rejects(loadActivity(db),/initialization/);
});

test('corrupt movement with valid FK or altered trigger blocks writes without repair',async t=>{
 for(const corrupt of [true,false]){
   const db=await setup(t);
   await post(db,open());
   const trigger=(await db.getFirstAsync("SELECT sql FROM sqlite_master WHERE name='personal_protect_UPDATE'")).sql;
   await db.execAsync('DROP TRIGGER personal_protect_UPDATE');
   await db.execAsync(corrupt ? 'UPDATE transactions SET amount_paise=1;'+trigger :
     'CREATE TRIGGER personal_protect_UPDATE BEFORE UPDATE ON transactions BEGIN SELECT 1; END');
   const before=await snapshot(db);
   assert.deepEqual(await db.getAllAsync('PRAGMA foreign_key_check'),[]);
   const result=await diagnose(db);
   assert.equal(result.ok,false);
   assert.match(result.issue,corrupt?/Movement mismatch.*A:post/:/Modified definition: personal_protect_UPDATE/);
   await assert.rejects(post(db,pay('X',1,1)),/not initialized/);
   await assert.rejects(createAccount(db,'Blocked','cash',100),/integrity check failed/);
   assert.deepEqual(await snapshot(db),before);
 }
});

test('v6 preflight fails before DDL for unknown marker or damaged schema',async t=>{
 for(const [sql,reason] of [["UPDATE schema_migrations SET name='unknown' WHERE version=5",/migration identity/],
   ['DROP INDEX idx_transactions_date',/v6 definition: idx_transactions_date/]]){
   const db=await fixture(t);
   await db.execAsync(sql);
   await assert.rejects(init(db),reason);
   assert.equal(await count(db,'schema_migrations'),6);
   assert.equal(await db.getFirstAsync("SELECT name FROM sqlite_master WHERE name GLOB 'personal_*'"),null);
 }
});

test('progress is bounded, all history ignores pure principal',async t=>{
 assert.deepEqual([-50,0,25,200].map(n=>progressWidth(n,100)),[0,0,25,100]);
 const db=await setup(t);
 await post(db,open());
 await post(db,{...pay('I',1,0,100),date:'2020-02-01'});
 const report=await cashReport(db,{label:'All history'});
 assert.equal(report.span.from,'2020-02-01');
 assert.equal(report.current.total.expense,100);
});

const entry={accountId:'a',categoryId:'cat_food',type:'expense',amountPaise:100,description:'Test',occurredAt:date};
test('standalone writes wait for an unrelated rollback, including deletion and nested services',async t=>{
 const db=await setup(t);
 await post(db,open());
 await saveEntry(db,{...entry,description:'Delete me'});
 const old=(await loadActivity(db)).entries.find(e=>e.description==='Delete me');
 let start,release;
 const entered=new Promise(f=>{start=f});
 const pause=new Promise(f=>{release=f});
 const failed=assert.rejects(db.withTransactionAsync(async()=>{
   await db.runAsync("UPDATE accounts SET name='rolled back' WHERE id='a'");
   start();
   await pause;
   throw Error('injected rollback');
 }),/injected rollback/);
 await entered;
 let settled=0;
 const tasks=[
   saveEntry(db,entry),removeEntry(db,old),createAccount(db,'New','cash',5),
   createIncomePlan(db,{name:'Plan',incomeType:'salary',expectedAmountPaise:300,frequency:'monthly',startDate:date}),
   post(db,pay('S',1,500000)),
   transaction(db,async tx=>transaction(tx,async inner=>createAccount(inner,'Nested','wallet',2)))
 ].map(p=>p.then(()=>{settled++}));
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(settled,0);
 release();
 await failed;
 await Promise.all(tasks);
 assert.equal((await db.getFirstAsync("SELECT name FROM accounts WHERE id='a'")).name,'A');
 assert.equal(await count(db,'accounts'),5);
 assert.equal(await count(db,'income_plans'),1);
 assert.equal(await count(db,'transactions'),3);
 assert.equal(await db.getFirstAsync('SELECT id FROM transactions WHERE id=?',old.id),null);
 assert.equal((await db.getFirstAsync("SELECT amount_paise FROM transactions WHERE description='Test'")).amount_paise,100);
 assert.equal((await totals(db)).owe,0);
});

test('independent connections serialize competing settlements and retain receipts after close',async t=>{
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'finasta-ledger-test-'));
 const file=path.join(dir,'synthetic.sqlite');
 const connections=new Set();
 t.after(()=>{
   for(const con of connections) con.close();
   fs.unlinkSync(file);
   fs.rmdirSync(dir);
 });
 async function connect(){
   const con=new DatabaseSync(file);
   connections.add(con);
   const db=adapter(con);
   await init(db);
   return db;
 }
 const db=await connect();
 await db.execAsync("INSERT INTO accounts(id,name,type) VALUES('a','A','bank'),('b','B','cash')");
 await reserve(db,open());
 await resume(db,'A');
 for(const con of connections) con.close();
 connections.clear();
 const a=await connect(),b=await connect();
 assert.equal((await pending(b)).operation,'A:post');
 await resume(a,'A');
 await acknowledge(b,'A',true);
 const race=await Promise.allSettled([post(a,pay('P',1,500000)),post(b,pay('Q',1,500000))]);
 assert.equal(race.filter(r=>r.status==='fulfilled').length,1);
 assert.match(race.find(r=>r.status==='rejected').reason.message,/Agreement changed|locked/);
 await rejected(b,pay('X',2,1),/settled agreement/);
 assert.equal((await totals(a)).owe,0);
 assert.equal(await count(b,'transactions'),2);
});

test('late interest uses posting period, reversal offsets it and closed carry remains unchanged',async t=>{
 const db=await setup(t);
 const d=new Date(now+'T00:00:00Z');
 d.setUTCDate(d.getUTCDate()-1);
 const yesterday=d.toISOString().slice(0,10);
 const id=await createBudget(db,{name:'Daily',periodType:'daily',startDate:yesterday,totalLimitPaise:100000,isRecurring:true,rolloverMode:'surplus'});
 await post(db,open());
 await advanceBudgetPeriodsThrough(db,id,now);
 const [active,closed]=await listBudgetPeriods(db,id);
 const saved=()=>db.getAllAsync('SELECT * FROM budget_period_allocations ORDER BY id');
 const before=await saved();
 await post(db,{...pay('L',1,100000,20000),date:yesterday});
 const read=p=>getBudgetPeriodSummary(db,p.id);
 const old=await read(closed),current=await read(active);
 assert.deepEqual([old.overallSpentPaise,old.lateInterestPaise,old.overallRemainingPaise],[0,20000,100000]);
 assert.deepEqual([current.overallRolloverInPaise,current.overallSpentPaise,current.appliedInterestPaise],[100000,20000,20000]);
 assert.equal((await monthly(db,yesterday,yesterday)).expensesPaise,20000);
 await post(db,correction(2,'L'));
 assert.equal((await monthly(db,now,now)).expensesPaise,-20000);
 assert.equal((await read(active)).overallSpentPaise,0);
 assert.deepEqual(await read(closed),old);
 assert.deepEqual(await saved(),before);
});

test('populated legacy v6 upgrade preserves all stored records and financial outputs',async t=>{
  const db=await fixture(t);
  const {createCommitment,details,reviewPayment}=require('../src/components/commitment-model.ts');
  const {createSavingsGoal,recordSavingsContribution}=require('../src/core/savings-goals.ts');
  const {allocateUnappliedPayment}=require('../src/core/commitment-payment-allocations.ts');
  const start='2020-01-01',due='2020-01-31';
  await createIncomePlan(db,{name:'Salary',incomeType:'salary',expectedAmountPaise:9000,frequency:'monthly',startDate:start});
  await db.execAsync("INSERT INTO app_settings(key,value_json) VALUES('sample','true'); INSERT INTO financial_preferences DEFAULT VALUES;");
  const b=await createBudget(db,{name:'Test',periodType:'monthly',startDate:start,totalLimitPaise:100000,isRecurring:true,rolloverMode:'surplus'});
  const id=await createCommitment(db,{name:'Vehicle',provider:'Demo',notes:'Sample',kind:'emi',frequency:'monthly',start,due,end:'',tracked:true,amount:'510',principal:'1000',months:'2',rate:'12',method:'flat'});
  const result=await reviewPayment(await details(db,id),{amount:'525',date:due,accountId:'a',categoryId:'cat_food',override:'',notes:'Test'}).save(db);
  await allocateUnappliedPayment(db,{paymentId:result.paymentId,installmentNumber:2,amountPaise:1200});
  await createAccountTransfer(db,{sourceAccountId:'a',destinationAccountId:'b',description:'Test',occurredAt:date,amountPaise:100});
  const goalId=await createSavingsGoal(db,{name:'Test',targetAmountPaise:500,startDate:start});
  await recordSavingsContribution(db,{goalId,amountPaise:123,contributedAt:date});
  await db.execAsync("INSERT INTO transactions(id,account_id,type,amount_paise,description,occurred_at) VALUES('x','b','income',9876,'Loan', '2020-01-05'),('y','a','expense',1234,'Lent','2020-01-06'),('z','c','income',123,'Credit settlement','2020-01-08')");
  await advanceBudgetPeriodsThrough(db,b,'2020-02-02');
  const tables=(await db.getAllAsync("select name from sqlite_master where type='table' and name not like 'sqlite_%' and name!='schema_migrations'")).map(r=>r.name)
  async function capture(){
   const rows={};for(const name of tables) rows[name]=await db.getAllAsync('SELECT * FROM '+name+' ORDER BY rowid');
   const report=await cashReport(db,{label:'Custom range',from:start,to:due});
   const data=await loadActivity(db);const periods=await listBudgetPeriods(db,b)
   return {rows,balances:await getAccountBalances(db),history:(await getAccountTransactionHistory(db,'a')).map(x=>[x.id,x.amount_paise,x.type]),finance:await monthly(db,start,due),income:await getIncomeReport(db,start,due),budget:await getBudgetPeriodSummary(db,periods.at(-1).id),totals:activityView(data.entries,all,'').totals,details:await details(db,id),csv:csv(report,true),summary:csv(report,false)}
  }
  const pre=await capture();await init(db);const after=await capture();

  assert.equal(pre.rows.commitment_payment_allocations.length,1);
  assert.equal(pre.rows.budget_periods.length,2);
  assert.equal(pre.rows.account_transfers.length,1);
  assert.equal(pre.rows.savings_contributions.length,1);
  assert.equal(pre.rows.income_plans.length,1);
  assert.equal(pre.rows.app_settings.length,1);
  assert.equal(pre.rows.financial_preferences.length,1);
  assert.deepEqual(after,pre);
  assert.equal(await count(db,'personal_operations'),0);
  await post(db,open());
  for (const table of ['commitment_payments','savings_contributions']){
    await assert.rejects(db.execAsync("UPDATE "+table+" SET transaction_id='personal:A:post'"),/Personal movement already linked/);
  }
  assert.equal((await diagnose(db)).ok,true);
});

test('large history pages do not overlap or omit same-day payments',async t=>{
 const db=await setup(t);
 await post(db,open());
 for(let i=1;i<1000;i++)await post(db,pay('p'+i,i,1));
 const pages=[];
 for(let i=0;i<1000;i+=50)pages.push(...await history(db,'A',i,50));
 assert.equal(new Set(pages.map(x=>x.id)).size,1000);
 assert.equal(pages[0].request_id,'p999');
 assert.equal(pages[999].request_id,'A');
 assert.equal((await totals(db)).owe,499001);
});

test('unexpected Expo paths fail before touching SQLite',async ()=>{
 for (const databasePath of ['blocked-production-example.sqlite','/test/finasta-debt-v7-hardened-preview.db']) {
   await assert.rejects(init({databasePath}),/Unexpected FINASTA database path/);
 }
});

test('interruption between ledger DDL and triggers rolls back on retry',async t=>{
 const db=await fixture(t);
 const exec=db.execAsync;
 db.execAsync=async sql=>{
   if(sql.includes('CREATE TRIGGER personal_reserved_id'))throw Error('mid-DDL interruption');
   return exec(sql);
 };
 await assert.rejects(init(db),/mid-DDL interruption/);
 assert.equal(await count(db,'schema_migrations'),6);
 assert.equal(await db.getFirstAsync("SELECT name FROM sqlite_master WHERE name GLOB 'personal_*'"),null);
 db.execAsync=exec;
 await init(db);
 assert.equal((await diagnose(db)).ok,true);
});

test('reopened rejected draft explains historical shortfall without reposting',async t=>{
 const db=await setup(t);
 await post(db,open());
 await post(db,pay('P',1,500000));
 await post(db,correction(2,'P'));
 await reserve(db,{...pay('X',3,500000),date:'2020-01-16'});
 const before=await snapshot(db);
 await assert.rejects(resume(db,'X'),/historical principal negative/);
 await init(db);
 assert.match((await pending(db)).issue,/exceeds the principal/);
 await acknowledge(db,'X',false);
 assert.deepEqual(await snapshot(db),before);
});

test('closed budget that already covers the posting date stays frozen',async t=>{
 const db=await setup(t);
 const id=await createBudget(db,{name:'Advanced',periodType:'daily',startDate:now,totalLimitPaise:5000,isRecurring:true,rolloverMode:'surplus'});
 const d=new Date(now+'T00:00:00Z');
 d.setUTCDate(d.getUTCDate()+1);
 await advanceBudgetPeriodsThrough(db,id,d.toISOString().slice(0,10));
 await post(db,open());
 await post(db,{...pay('L',1,1000,200),date:now});
 const [next,closed]=await listBudgetPeriods(db,id);
 assert.equal((await getBudgetPeriodSummary(db,closed.id)).overallSpentPaise,0);
 assert.equal((await getBudgetPeriodSummary(db,next.id)).overallSpentPaise,200);
});

test('fresh personal initialization rolls back incomplete baseline and retries with a new handle', async t => {
  const con = new DatabaseSync(':memory:');
  t.after(() => con.close());
  const db = adapter(con);
  const exec = db.execAsync;
  db.execAsync = async sql => {
    await exec(sql);
    if (sql.includes('CREATE TABLE IF NOT EXISTS accounts')) throw Error('startup interrupted');
  };
  await assert.rejects(init(db), /startup interrupted/);
  assert.equal(con.prepare("SELECT count(*) n FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'").get().n, 0);
  const reopened = adapter(con);
  await init(reopened);
  assert.equal(await count(reopened, 'schema_migrations'), 8);
  assert.deepEqual(await diagnose(reopened), {ok:true});
});
