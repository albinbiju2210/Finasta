const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { sha256 } = require('js-sha256');
const { setup, adapter, open, pay, date } = require('../scripts/ledger-fixture.cjs');
const { exportBackup, inspectBackup, restoreBackup } = require('../src/core/recovery.ts');
const { reserve, commitOnce, outstanding, acknowledgeSubmission } = require('../src/core/submissions.ts');
const { post, totals } = require('../src/core/personal.ts');
const { initializeDatabase } = require('../src/core/database/index.ts');
const { createTransaction, updateTransaction } = require('../src/core/transaction-service.ts');
const { getAccountBalances } = require('../src/core/account-balances.ts');
const { parseRupeesToPaise } = require('../src/core/money.ts');
const { amountInput, loadActivity, removeEntry } = require('../src/components/transaction-model.ts');
const { getLoanAnalyticsSummary, getMonthlyFinanceOverview } = require('../src/core/financial-analytics.ts');
const { createBudget, advanceBudgetPeriodsThrough, listBudgetPeriods, getBudgetPeriodSummary, calculateBudgetRemaining } = require('../src/core/budget-workflows.ts');
const { createCommitment, details, reviewPayment } = require('../src/components/commitment-model.ts');
const { allocateUnappliedPayment } = require('../src/core/commitment-payment-allocations.ts');

const entry = {kind:'entry',input:{type:'expense',description:'Tea',accountId:'a',categoryId:'cat_food',amountPaise:101,occurredAt:date+'T12:00:00'}};
const transfer = {kind:'transfer',input:{sourceAccountId:'a',destinationAccountId:'b',amountPaise:240,occurredAt:date,description:'Move'}};
const image = async db => JSON.parse(await exportBackup(db,'1.0')).image.tables;

test('exact conversions, display round trips and intermediate overflow', () => {
  for (const [text,value] of [['0',0],['0.01',1],['0.10',10],['1.00',100],['80000000000000.01',8000000000000001],['90071992547409.91',Number.MAX_SAFE_INTEGER]]) {
    assert.equal(parseRupeesToPaise(text),value);
    assert.equal(parseRupeesToPaise(amountInput(value)),value);
  }
  for (const text of ['90071992547409.92','1.005','',' ','-1','+1','1.','Infinity','NaN','1e2','1,200','0x12']) assert.equal(parseRupeesToPaise(text),null);
  assert.throws(()=>calculateBudgetRemaining(Number.MAX_SAFE_INTEGER,2,2));
});

test('one receipt per user intent, across connection loss, retry and deliberate repeat', async t => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'finasta-ledger-test-'));
  const file=path.join(dir,'synthetic.sqlite');
  let con=new DatabaseSync(file);
  t.after(()=>{con.close();fs.rmSync(dir,{recursive:true,force:true});});
  let db=adapter(con);
  await initializeDatabase(db);
  con.exec("INSERT INTO accounts(id,name,type) VALUES('a','A','cash'),('b','B','bank')");
  const cat=con.prepare("SELECT id FROM categories WHERE type='income'").get().id;
  const income={kind:'entry',input:{...entry.input,type:'income',categoryId:cat,amountPaise:400}};
  for (const command of [entry,income,transfer]) {
    const [first,again]=await Promise.all([reserve(db,command),reserve(db,command)]);
    assert.equal(first.id,again.id);
    con.close();con=new DatabaseSync(file);db=adapter(con);await initializeDatabase(db);
    const pending=await outstanding(db,command.kind);
    const [result,duplicate]=await Promise.all([commitOnce(db,pending),commitOnce(db,pending)]);
    assert.equal(result,duplicate);
    con.close();con=new DatabaseSync(file);db=adapter(con);await initializeDatabase(db);
    const done=await outstanding(db,command.kind);
    assert.equal(done.result,result);
    await assert.rejects(commitOnce(db,{...done,command:{...command,input:{...command.input,amountPaise:88}}}));
    await acknowledgeSubmission(db,done);
    assert.equal(await commitOnce(db,first),result);
    const other=await reserve(db,command);
    assert.notEqual(other.id,first.id);
    await commitOnce(db,other);
    await acknowledgeSubmission(db,await outstanding(db,command.kind));
  }
  assert.equal(con.prepare('select count(*) n from transactions').get().n,4);
  assert.equal(con.prepare('select count(*) n from account_transfers').get().n,2);
  const a=await getAccountBalances(db);
  assert.equal(a.find(r=>r.id==='a').current_balance_paise,118);
  assert.equal(a.find(r=>r.id==='b').current_balance_paise,480);
  assert.equal((await getMonthlyFinanceOverview(db,date,date)).netPaise,598);
});

test('receipt failure rolls back movement and permits same-ticket retry',async t=>{
  const db=await setup(t);
  const pending=await reserve(db,transfer);
  const run=db.runAsync;
  db.runAsync=async(sql,...args)=>{
    if(String(args[0]).startsWith('submit.receipt.')) throw Error('interrupt');
    return run(sql,...args);
  };
  await assert.rejects(commitOnce(db,pending),/interrupt/);
  db.runAsync=run;
  assert.equal((await outstanding(db,'transfer')).result,undefined);
  assert.equal((await db.getFirstAsync('SELECT count(*) n FROM account_transfers')).n,0);
  await commitOnce(db,pending);
  assert.equal((await db.getFirstAsync('SELECT count(*) n FROM account_transfers')).n,1);
});

test('mixed reminder-only EMI and tracked balance are not a complete zero',async t=>{
  const db=await setup(t);
  assert.equal((await getLoanAnalyticsSummary(db)).outstandingPrincipalPaise,0);
  await createCommitment(db,terms);
  assert.equal((await getLoanAnalyticsSummary(db)).outstandingPrincipalPaise,100000);
  await createCommitment(db,{...terms,name:'Reminder',tracked:false});
  assert.equal((await getLoanAnalyticsSummary(db)).outstandingPrincipalPaise,null);
});

const terms={name:'Vehicle',provider:'Demo',notes:'Sample',kind:'emi',frequency:'monthly',start:'2020-01-01',due:'2020-01-31',end:'',tracked:true,amount:'510',principal:'1000',months:'2',rate:'12',method:'flat'};
const payment={accountId:'a',categoryId:'cat_food',amount:'525',date:terms.due,override:'',notes:''};
test('closed spending, EMI and later allocations locked without changing rollover',async t=>{
  const db=await setup(t);
  const b=await createBudget(db,{ name:'Plan', periodType:'monthly', startDate:terms.start,totalLimitPaise:100000,isRecurring:true,rolloverMode:'surplus'});
  const id=await createTransaction(db,entry.input);
  const loan=await createCommitment(db,terms);
  const paid=await reviewPayment(await details(db,loan),payment).save(db);
  const another=await createCommitment(db,{...terms,name:'Other'});
  await advanceBudgetPeriodsThrough(db,b,'2020-02-02');
  const periods=await listBudgetPeriods(db,b);
  const capture=()=>Promise.all(periods.map(p=>getBudgetPeriodSummary(db,p.id)));
  const before=await capture();
  await assert.rejects(createTransaction(db,entry.input),/closed budget/);
  await assert.rejects(updateTransaction(db,{...entry.input,transactionId:id,occurredAt:'2020-02-04T12:00:00'}),/closed budget/);
  await assert.rejects(removeEntry(db,(await loadActivity(db)).entries.find(r=>r.id===id)),/closed budget/);
  await assert.rejects(reviewPayment(await details(db,another),payment).save(db),/closed budget/);
  await assert.rejects(allocateUnappliedPayment(db,{paymentId:paid.paymentId,installmentNumber:2,amountPaise:1200}),/closed budget/);
  assert.deepEqual(await capture(),before);
  await createTransaction(db,{...entry.input,occurredAt:'2020-02-05T12:00:00'});
});

test('full v8 restore, rollback, tampering, incompatible metadata and exact replay',async t=>{
  const db=await setup(t),scratch=await setup(t),target=await setup(t);
  await post(db,open());
  await post(db,pay('P',1,5000,20));
  const ticket=await reserve(db,transfer);
  await commitOnce(db,ticket);
  await createTransaction(target,entry.input);
  const before=await image(target);
  const text=await exportBackup(db,'1.0');
  const preview=await inspectBackup(text,scratch);
  assert.equal(preview.transactions,2);
  assert.equal(preview.transfers,1);
  for(const mutate of [x=>x.schema=6,x=>delete x.version,x=>x.tables.pop(),
    x=>x.tables.find(t=>t.name==='accounts').rows.pop(),
    x=>x.tables.find(t=>t.name==='transactions').rows[0][2]='absent']) {
    const data=JSON.parse(text);
    mutate(data.image);
    data.sha256=sha256(JSON.stringify(data.image));
    const bad=JSON.stringify(data);
    await assert.rejects(restoreBackup(target,bad,scratch,sha256(bad)),String(mutate));
    assert.deepEqual(await image(target),before);
  }
  await assert.rejects(inspectBackup(text.slice(0,-1),scratch));
  await assert.rejects(inspectBackup(text.replace('FINASTA','BAD'),scratch));
  await assert.rejects(restoreBackup(target,text,scratch,'wrong'));
  const run=target.runAsync;
  target.runAsync=async(sql,...params)=>{
    if(sql.includes('INSERT INTO "transactions"')) throw Error('interrupted');
    return run(sql,...params);
  };
  await assert.rejects(restoreBackup(target,text,scratch,preview.digest),/interrupted/);
  target.runAsync=run;
  assert.deepEqual(await image(target),before);
  await restoreBackup(target,text,scratch,preview.digest);
  assert.deepEqual(await image(target),await image(db));
  assert.equal((await totals(target)).owe,495000);
  await commitOnce(target,ticket);
  assert.deepEqual(await image(target),await image(db));
  assert.equal((await getMonthlyFinanceOverview(target,date,date)).expensesPaise,20);
});

test('abrupt exit mid-restore recovers the old file, retry reopens the complete replacement',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'finasta-ledger-test-'));
  const file=path.join(dir,'synthetic.sqlite');
  let con=new DatabaseSync(file);
  t.after(()=>{con.close();fs.rmSync(dir,{recursive:true,force:true});});
  let db=adapter(con);
  await initializeDatabase(db);
  const before=await image(db);
  con.close();
  const source=await setup(t);
  await post(source,open());
  const text=await exportBackup(source,'1');
  const child=spawnSync(process.execPath,['-e',`
    const {adapter}=require('./scripts/ledger-fixture.cjs');
    const {DatabaseSync}=require('node:sqlite');
    const {initializeDatabase}=require('./src/core/database/index.ts');
    const {restoreBackup}=require('./src/core/recovery.ts');
    const {sha256}=require('js-sha256');
    (async()=>{
      const text=require('fs').readFileSync(0,'utf8');
      const db=adapter(new DatabaseSync(process.argv[1]));
      const scratch=adapter(new DatabaseSync(':memory:'));
      await initializeDatabase(db); await initializeDatabase(scratch);
      const run=db.runAsync;
      db.runAsync=async(sql,...args)=>{
        const result=await run(sql,...args);
        if(sql.includes('INSERT INTO "accounts"'))process.exit(54);
        return result;
      };
      await restoreBackup(db,text,scratch,sha256(text));
    })()
  `,file],{input:text,encoding:'utf8',cwd:path.dirname(require.resolve('../package.json')),timeout:20000});
  assert.equal(child.status,54,child.stderr);
  con=new DatabaseSync(file);db=adapter(con);await initializeDatabase(db);
  assert.deepEqual(await image(db),before);
  await restoreBackup(db,text,await setup(t),sha256(text));
  con.close();con=new DatabaseSync(file);db=adapter(con);await initializeDatabase(db);
  assert.deepEqual(await image(db),await image(source));
});

test('transfer balance overflow rolls back and credit settlement stays blocked',async t=>{
  const db=await setup(t);
  await db.runAsync("UPDATE accounts SET opening_balance_paise=? WHERE id='b'",Number.MAX_SAFE_INTEGER);
  await assert.rejects(commitOnce(db,await reserve(db,transfer)),/balance/i);
  assert.equal((await db.getFirstAsync('SELECT count(*) n FROM account_transfers')).n,0);
  await acknowledgeSubmission(db,await outstanding(db,'transfer'));
  const card={kind:'transfer',input:{...transfer.input,destinationAccountId:'c'}};
  await assert.rejects(commitOnce(db,await reserve(db,card)),/credit/i);
  await createTransaction(db,{...entry.input,accountId:'c'});
  assert.equal((await getAccountBalances(db)).find(a=>a.id==='c').current_balance_paise,null);
  assert.equal((await getMonthlyFinanceOverview(db,date,date)).expensesPaise,101);
});

test('restore replaces a populated personal ledger, loan, budget and savings, preserving links',async t=>{
  const from=await setup(t),to=await setup(t),scratch=await setup(t);
  await post(to,open('old'));
  await post(to,pay('oldpay',1,150,20,'old'));
  await post(from,open());
  const id=await createCommitment(from,terms);
  const paid=await reviewPayment(await details(from,id),payment).save(from);
  await allocateUnappliedPayment(from,{paymentId:paid.paymentId,installmentNumber:2,amountPaise:1200});
  const b=await createBudget(from,{ name:'Plan', periodType:'monthly', startDate:terms.start,totalLimitPaise:100000,isRecurring:true,rolloverMode:'surplus'});
  await advanceBudgetPeriodsThrough(from,b,'2020-02-02');
  const {createSavingsGoal,recordSavingsContribution}=require('../src/core/savings-goals.ts');
  const goalId=await createSavingsGoal(from,{name:'Goal',targetAmountPaise:500,startDate:terms.start});
  await recordSavingsContribution(from,{goalId,amountPaise:123,contributedAt:date});
  await require('../src/core/income-plans.ts').createIncomePlan(from,{name:'Salary',incomeType:'salary',expectedAmountPaise:9000,frequency:'monthly',startDate:terms.start});
  const text=await exportBackup(from,'1');
  await restoreBackup(to,text,scratch,sha256(text));
  assert.deepEqual(await image(to),await image(from));
  assert.equal((await details(to,id)).item.loan.outstandingPrincipalPaise,49800);
  assert.equal((await getMonthlyFinanceOverview(to,'2020-01-01','2020-01-31')).expensesPaise,2000);
  await post(to,pay('after',1,100,0));
  assert.equal((await totals(to)).owe,499900);
});

test('open spending cannot be moved into a closed period',async t=>{
  const db=await setup(t);
  const b=await createBudget(db,{name:'Plan',periodType:'monthly',startDate:terms.start,totalLimitPaise:100000,isRecurring:true,rolloverMode:'surplus'});
  await advanceBudgetPeriodsThrough(db,b,'2020-02-02');
  const transactionId=await createTransaction(db,{...entry.input,occurredAt:'2020-02-05T12:00:00'});
  const before=await image(db);
  await assert.rejects(updateTransaction(db,{...entry.input,transactionId}),/closed budget/);
  assert.deepEqual(await image(db),before);
});

test('backup preview rejects changed checksum and persistent scratch, pending retry remains explicit',async t=>{
  const db=await setup(t),scratch=await setup(t),target=await setup(t);
  const pending=await reserve(db,entry);
  const text=await exportBackup(db,'1.0');
  const altered=JSON.parse(text);
  altered.image.version='1.1';
  await assert.rejects(inspectBackup(JSON.stringify(altered),scratch));
  await assert.rejects(inspectBackup(text,{databasePath:'/fake/persistent.sqlite'}),/incompatible/);
  const before=await image(target);
  const preview=await inspectBackup(text,scratch);
  assert.deepEqual(await image(target),before);
  await restoreBackup(target,text,scratch,preview.digest);
  const saved=await outstanding(target,'entry');
  assert.deepEqual(saved,pending);
  assert.equal((await target.getFirstAsync('SELECT count(*) n FROM transactions')).n,0);
  await acknowledgeSubmission(target,saved);
  await assert.rejects(commitOnce(target,saved),/changed/);
  assert.equal((await target.getFirstAsync('SELECT count(*) n FROM transactions')).n,0);
});
