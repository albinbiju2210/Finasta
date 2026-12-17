const test=require('node:test');
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {sha256}=require('js-sha256');
const {setup,fixture,date}=require('../scripts/ledger-fixture.cjs');
const {applyPersonalMigration}=require('../src/core/database/personal.ts');
const {transaction}=require('../src/core/database/ownership.ts');
const {initializeDatabase}=require('../src/core/database/index.ts');
const {reserve,commitOnce,outstanding,acknowledgeSubmission}=require('../src/core/submissions.ts');
const {getAccountBalances}=require('../src/core/account-balances.ts');
const {createTransaction}=require('../src/core/transaction-service.ts');
const {readCard}=require('../src/core/card-service.ts');
const {getMonthlyFinanceOverview}=require('../src/core/financial-analytics.ts');
const {cashReport}=require('../src/components/analytics-model.ts');
const {loadActivity,activityView}=require('../src/components/transaction-model.ts');
const {seal,unseal}=require('../src/core/backup-security.ts');
const {exportBackup,restoreBackup,inspectBackup}=require('../src/core/recovery.ts');
const pwd='Test-only key ₹ 42';
const charge=(db,amountPaise,accountId='c')=>createTransaction(db,{accountId,amountPaise,description:'Tea',type:'expense',categoryId:'cat_food',occurredAt:date});
const card=async(db,action,amountPaise,meta={})=>{
 const command={kind:'card',input:{card:'c',action,amountPaise,occurredAt:date,description:action,...meta}};
 const token=await reserve(db,command);
 try{
   const [id,replay]=await Promise.all([commitOnce(db,token),commitOnce(db,token)]);
   assert.equal(id,replay);
   return id;
 }finally{await acknowledgeSubmission(db,await outstanding(db,'card',command.input.card));}
};
const book=async(db,id='c')=>(await readCard(db,id)).book;
const balance=async(db,id)=>(await getAccountBalances(db)).find(a=>a.id===id).current_balance_paise;

test('v7 to v8 interruption preserves unknown historical activity and retries without backfill',async t=>{
 const db=await fixture(t);
 await db.runAsync("INSERT INTO transactions(id,type,account_id,category_id,description,amount_paise,occurred_at) VALUES('old','expense','c','cat_food','Old',350,?)",date);
 await transaction(db,applyPersonalMigration);
 const run=db.runAsync;
 db.runAsync=async(sql,...args)=>{const r=await run(sql,...args);if(args[0]===8)throw Error('interrupt');return r;};
 await assert.rejects(initializeDatabase(db),/interrupt/);
 assert.equal((await db.getFirstAsync('SELECT max(version) n FROM schema_migrations')).n,7);
 assert.equal((await db.getFirstAsync("SELECT count(*) n FROM sqlite_master WHERE name LIKE 'card_%'")).n,0);
 db.runAsync=run;
 await initializeDatabase(db);
 assert.equal((await book(db)).balance,null);
 assert.equal((await book(db)).rows.length,0);
 assert.equal((await getMonthlyFinanceOverview(db,date,date)).expensesPaise,350);
 await assert.rejects(card(db,'payment',1,{funding:'a'}),/unknown/);
});

test('card purchases, partial and exact settlements, refund credit, reversal and cash reconcile',async t=>{
 const db=await setup(t);
 await card(db,'opening',100,{ceiling:10000});
 const original='charge:'+await charge(db,500);
 await charge(db,50);
 await card(db,'payment',200,{funding:'b'});
 assert.equal((await book(db)).balance,450);
 await assert.rejects(card(db,'payment',451,{funding:'b'}),/exceeds/);
 const payment=await card(db,'payment',450,{funding:'a'});
 assert.equal((await book(db)).balance,0);
 const refund=await card(db,'refund',100,{original});
 await card(db,'refund',50,{original});
 await assert.rejects(card(db,'refund',351,{original}),/exceeds/);
 assert.equal((await book(db)).balance,-150);
 assert.equal(await balance(db,'a'),-450);
 assert.equal(await balance(db,'b'),-200);
 assert.equal(await balance(db,'c'),null);
 const result=await getMonthlyFinanceOverview(db,date,date);
 assert.deepEqual([result.incomePaise,result.expensesPaise],[0,400]);
 const a=await loadActivity(db);
 assert.equal(activityView(a.entries,{category:''},'').totals.net,-400);
 assert.equal((await cashReport(db,{label:'Custom range',from:date,to:date},date)).current.total.net,-400);
 await card(db,'reverse',100,{original:refund});
 await assert.rejects(card(db,'reverse',100,{original:refund}));
 await card(db,'reverse',450,{original:payment});
 assert.equal(await balance(db,'a'),0);
 assert.equal((await book(db)).balance,400);
 assert.equal((await book(db)).available,9600);
});

test('cards and statement closing dates are independent, charges are immutable and reversible',async t=>{
 const db=await setup(t);
 await db.runAsync("INSERT INTO accounts(id,name,type) VALUES('d','Second','credit')");
 await card(db,'opening',0);
 await card(db,'opening',800,{card:'d'});
 const id=await charge(db,1234);
 await charge(db,100,'d');
 await card(db,'statement',0,{due:'2020-02-01'});
 await card(db,'statement',0,{card:'d',occurredAt:'2020-01-23'});
 await assert.rejects(db.runAsync("UPDATE transactions SET amount_paise=2 WHERE id=?",id));
 await assert.rejects(card(db,'refund',50,{card:'d',original:'charge:'+id}));
 await card(db,'reverse',1234,{original:'charge:'+id,occurredAt:'2020-01-16'});
 assert.equal((await book(db)).balance,0);
 assert.equal((await book(db)).statements[0].balance,1234);
 assert.equal((await book(db,'d')).statements[0].balance,900);
 assert.equal((await getMonthlyFinanceOverview(db,'2020-01-16','2020-01-16')).expensesPaise,-1234);
});

test('encrypted card history round trips, rejects tampering, wrong keys and unsupported costs',async t=>{
 const db=await setup(t),target=await setup(t),scratch=await setup(t);
 await card(db,'opening',400);
 const original='charge:'+await charge(db,300);
 await card(db,'refund',123,{original});
 await card(db,'payment',200,{funding:'a'});
 await db.execAsync("WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<12000) INSERT INTO app_settings(key,value_json) SELECT 'test.'||x,'true' FROM n");
 const raw=await exportBackup(db,'test');
 const file=await seal(raw,pwd,pwd,randomBytes);
 assert.ok(!file.includes('Tea')&&!file.includes(pwd));
 const envelope=JSON.parse(file);
 await assert.rejects(unseal(file,'wrong'),/incorrect/);
 for(const key of ['N','format','nonce']){
   const e=JSON.parse(file);
   e.header[key]=key==='nonce'?'ff'.repeat(24):999;
   await assert.rejects(unseal(JSON.stringify(e),pwd));
 }
 envelope.ciphertext=(envelope.ciphertext[0]==='0'?'1':'0')+envelope.ciphertext.slice(1);
 await assert.rejects(unseal(JSON.stringify(envelope),pwd));
 await assert.rejects(seal(raw,pwd,'other',randomBytes));
 const {text}=await unseal(file,pwd);
 assert.equal(text,raw);
 await restoreBackup(target,text,scratch,sha256(text));
 assert.deepEqual(JSON.parse(await exportBackup(target,'test')).image.tables,JSON.parse(raw).image.tables);
 assert.equal((await book(target)).balance,377);
});

test('legacy plaintext v7 preflight adds only the v8 marker and empty journal',async t=>{
 const db=await setup(t),other=await setup(t),scratch=await setup(t);
 const x=JSON.parse(await exportBackup(db,'test'));
 x.image.schema=7;
 x.image.tables=x.image.tables.filter(t=>t.name!=='card_events');
 x.image.tables.find(t=>t.name==='schema_migrations').rows.pop();
 x.image.counts=x.image.tables.map(t=>t.rows.length);
 x.sha256=sha256(JSON.stringify(x.image));
 const {text,legacy}=await unseal(JSON.stringify(x),'');
 assert.equal(legacy,true);
 const preview=await inspectBackup(text,scratch);
 await restoreBackup(other,text,scratch,preview.digest);
 assert.equal((await book(other)).balance,null);
 assert.equal((await other.getFirstAsync('SELECT max(version) v FROM schema_migrations')).v,8);
});

test('closed budget rejects a charge correction while a later refund adjusts only open spending',async t=>{
 const db=await setup(t);
 const {createBudget,advanceBudgetPeriodsThrough,listBudgetPeriods,getBudgetPeriodSummary}=require('../src/core/budget-workflows.ts');
 const budget=await createBudget(db,{name:'Spending',periodType:'monthly',startDate:'2020-01-01',totalLimitPaise:50000,isRecurring:true,rolloverMode:'surplus'});
 const original='charge:'+await charge(db,500);
 assert.equal((await book(db)).balance,null);
 await advanceBudgetPeriodsThrough(db,budget,'2020-02-02');
 const periods=await listBudgetPeriods(db,budget);
 const closed=periods.find(p=>p.status==='closed');
 const current=periods.find(p=>p.status!=='closed');
 const snapshot=await getBudgetPeriodSummary(db,closed.id);
 assert.equal(snapshot.overallSpentPaise,500);
 await assert.rejects(card(db,'refund',100,{original}),/closed budget/);
 await assert.rejects(card(db,'reverse',500,{original,occurredAt:'2020-02-01'}),/closed budget/);
 await card(db,'refund',150,{original,occurredAt:'2020-02-01'});
 assert.deepEqual(await getBudgetPeriodSummary(db,closed.id),snapshot);
 assert.equal((await getBudgetPeriodSummary(db,current.id)).overallSpentPaise,-150);
 assert.equal((await book(db)).balance,null);
});

test('backdated refund cannot invalidate a later settlement and funding history shows one debit',async t=>{
 const db=await setup(t);
 const {getAccountTransactionHistory}=require('../src/core/account-history.ts');
 await card(db,'opening',0);
 const original='charge:'+await charge(db,300);
 await card(db,'payment',300,{funding:'a',occurredAt:'2020-01-18'});
 await assert.rejects(card(db,'refund',1,{original,occurredAt:'2020-01-16'}),/exceeds/);
 const history=await getAccountTransactionHistory(db,'a');
 assert.equal(history.length,1);
 assert.equal(history[0].amount_paise,300);
 assert.equal((await book(db)).balance,0);
 await assert.rejects(card(db,'payment',1,{funding:'c'}),/funding/);
 await assert.rejects(card(db,'payment',0,{funding:'b'}),/invalid/);
 await assert.rejects(card(db,'refund',1.5,{original}),/invalid/);
});

test('duplicate expense intents stay separate and overflow rolls back the card journal',async t=>{
 const db=await setup(t);
 await card(db,'opening',Number.MAX_SAFE_INTEGER-2);
 await charge(db,1);
 await charge(db,1);
 await assert.rejects(charge(db,1),/balance/);
 assert.equal((await book(db)).balance,Number.MAX_SAFE_INTEGER);
 assert.equal((await db.getFirstAsync('select count(*) n from transactions')).n,2);
 await assert.rejects(db.runAsync('DELETE FROM card_events'),/Immutable/);
 await assert.rejects(card(db,'opening',0),/already/);
});
