const test=require('node:test');
const assert=require('node:assert/strict');
const {Buffer}=require('node:buffer');
const {randomBytes}=require('node:crypto');
const {setup,fixture,date,open,pay}=require('../scripts/ledger-fixture.cjs');
const {applyPersonalMigration}=require('../src/core/database/personal.ts');
const {transaction}=require('../src/core/database/ownership.ts');
const {initializeDatabase}=require('../src/core/database/index.ts');
const {reserve,commitOnce,outstanding,acknowledgeSubmission}=require('../src/core/submissions.ts');
const {getAccountBalances}=require('../src/core/account-balances.ts');
const {createTransaction}=require('../src/core/transaction-service.ts');
const {readCard}=require('../src/core/card-service.ts');
const {seal,unseal}=require('../src/core/backup-security.ts');
const {exportBackup,restoreBackup,inspectBackup}=require('../src/core/recovery.ts');
const {acquireDocumentLease}=require('../src/core/web-ownership.ts');

test('web provider remounts share one lease and wait for the previous owner',async()=>{
  await acquireDocumentLease(undefined);
  let grant,requests=0,ready=false;
  const locks={request(name,options,fn){
    assert.equal(name,'finasta:sqlite:opfs');
    assert.equal(options.mode,'exclusive');
    requests++;
    grant=fn;
    return new Promise(()=>{});
  }};
  const first=acquireDocumentLease(locks);
  first.then(()=>{ready=true;});
  assert.equal(acquireDocumentLease(locks),first);
  await Promise.resolve();
  assert.equal(ready,false);
  grant();
  await first;
  assert.equal(ready,true);
  assert.equal(acquireDocumentLease(locks),first);
  assert.equal(requests,1);
});

const charge=(db,amountPaise,accountId='c')=>createTransaction(db,{accountId,amountPaise,description:'Tea',type:'expense',categoryId:'cat_food',occurredAt:'2020-02-12'});
const card=async(db,action,amountPaise,meta={})=>{
 const command={kind:'card',input:{card:'c',action,amountPaise,occurredAt:'2020-02-12',description:action,...meta}};
 const token=await reserve(db,command);
 try{
   const [id,replay]=await Promise.all([commitOnce(db,token),commitOnce(db,token)]);
   assert.equal(id,replay);
   return id;
 }finally{await acknowledgeSubmission(db,await outstanding(db,'card',command.input.card));}
};
const book=async(db,id='c')=>(await readCard(db,id)).book;

const {prepareCommand}=require('../src/core/personal.ts');
const {createIncomePlan}=require('../src/core/income-plans.ts');
const {createBudget,advanceBudgetPeriodsThrough}=require('../src/core/budget-workflows.ts');
const {createAccountTransfer}=require('../src/core/account-transfers.ts');

test('mixed v7 ledger rolls back, upgrades once and survives encrypted replacement',async t=>{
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

  await transaction(db,applyPersonalMigration);
  for(const command of [open(),open('B','lent'),pay('P',1,2000,500)]){
    const row=prepareCommand(command);
    const keys=Object.keys(row);
    await db.runAsync('INSERT INTO personal_requests('+keys.join(',')+') VALUES('+keys.map(()=>'?').join(',')+')',...Object.values(row));
  }
  const tables=await db.getAllAsync("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name!='schema_migrations'");
  async function snapshot(){
    const rows={};
    for(const {name} of tables) rows[name]=await db.getAllAsync('SELECT * FROM '+name+' ORDER BY rowid');
    return rows;
  }
  const before=await snapshot();
  assert.equal(before.personal_operations.length,3);
  assert.equal(before.commitment_payment_allocations.length,1);
  const run=db.runAsync;
  db.runAsync=async(sql,...params)=>{
    const result=await run(sql,...params);
    if(params[0]===8) throw Error('simulated failure');
    return result;
  };
  try{await assert.rejects(initializeDatabase(db),/simulated failure/);}finally{db.runAsync=run;}
  assert.deepEqual(await snapshot(),before);
  assert.equal((await db.getFirstAsync('SELECT MAX(version) v FROM schema_migrations')).v,7);
  assert.equal(await db.getFirstAsync("SELECT name FROM sqlite_master WHERE name LIKE 'card_%'"),null);
  await initializeDatabase(db);
  await initializeDatabase(db);
  assert.deepEqual(await snapshot(),before);
  assert.equal((await book(db)).balance,null);
  await card(db,'opening',10000);
  const original='charge:'+await charge(db,5000);
  await card(db,'payment',6000,{funding:'b'});
  await card(db,'refund',1500,{original});
  await card(db,'statement',0,{due:'2020-03-01'});
  assert.equal((await book(db)).statements[0].balance,7500);
  const cash=async()=>(await getAccountBalances(db)).find(x=>x.id==='a').current_balance_paise;
  const initial=await cash();
  const ids=await Promise.all(Array.from({length:10},(_,i)=>Promise.all([charge(db,i+1,'a'),cash()])));
  assert.equal(new Set(ids.map(x=>x[0])).size,10);
  assert.equal(await cash(),initial-55);
  const count=process.env.FINASTA_M3_LARGE==='1'?20000:100;
  await db.runAsync(`WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<?)
    INSERT INTO transactions(id,account_id,type,category_id,amount_paise,description,occurred_at)
    SELECT 'bulk'||i,'b','expense','cat_food',i,'Sample purchase '||i,date('2021-01-01','+'||(i%1200)||' days') FROM n`,count);
  const scratch=await setup(t),target=await setup(t);
  const stats={count,bytes:(await db.getFirstAsync('PRAGMA page_size')).page_size*(await db.getFirstAsync('PRAGMA page_count')).page_count,rssStart:process.memoryUsage().rss};
  async function time(name,fn){
    const start=performance.now();
    const result=await fn();
    stats[name]=Math.round(performance.now()-start);
    return result;
  }
  const raw=await time('exportMs',()=>exportBackup(db,'test'));
  const pw=randomBytes(24).toString('hex');
  const file=await time('encryptMs',()=>seal(raw,pw,pw,randomBytes));
  stats.encryptedBytes=Buffer.byteLength(file);
  const {text}=await time('decryptMs',()=>unseal(file,pw));
  assert.equal(text===raw,true);
  const preview=await time('previewMs',()=>inspectBackup(text,scratch));
  await time('restoreMs',()=>restoreBackup(target,text,scratch,preview.digest));
  stats.maxRSSKiB=process.resourceUsage().maxRSS;
  const image=JSON.parse(raw).image.tables;
  assert.deepEqual(JSON.parse(await exportBackup(target,'test')).image.tables,image);
  for(const con of [db,target]){
    assert.equal((await con.getFirstAsync('PRAGMA integrity_check')).integrity_check,'ok');
    assert.deepEqual(await con.getAllAsync('PRAGMA foreign_key_check'),[]);
  }
  console.log({...stats,tables:image.length,transactions:image.find(x=>x.name==='transactions').rows.length});
});
