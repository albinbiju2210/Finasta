// This script constructs only disposable :memory: databases.
const {setup,pay,open,date}=require('./ledger-fixture.cjs');
const {post,overview,history,totals}=require('../src/core/personal.ts');
const {getMonthlyFinanceOverview:monthly}=require('../src/core/financial-analytics.ts');
const {diagnose}=require('../src/core/database/personal.ts');
const t={after(fn){this.close=fn;}};
async function benchmark(n) {
 const db=await setup(t);
 for(let i=0;i<20;i++) await post(db,open('A'+i,i%2?'lent':'owe'));
 // Bulk-load deterministic fixture rows only inside this in-memory database.
 const triggers=await db.getAllAsync("SELECT name,sql FROM sqlite_master WHERE type='trigger' AND name GLOB 'personal_*'");
 await db.execAsync(triggers.map(r=>'DROP TRIGGER '+r.name+';').join('\n'));
 await db.execAsync(`
 BEGIN; CREATE TEMP TABLE seq AS WITH RECURSIVE x(i) AS (VALUES(0) UNION ALL SELECT i+1 FROM x WHERE i+1<${n-20}) SELECT i FROM x;
 INSERT INTO personal_requests(id,action,agreement_id,account_id,day,notes,reason,principal,interest,expected_version)
 SELECT 'P'||i,'pay','A'||(i%20),'a','2020-01-15','','',1,1,1+i/20 FROM seq;
 INSERT INTO personal_operations SELECT 'P'||i||':post','P'||i,'A'||(i%20),'payment','post','a','2020-01-15',1,1,NULL,'personal:P'||i||':post' FROM seq;
 INSERT INTO transactions(id,account_id,type,amount_paise,description,occurred_at)
 SELECT 'personal:P'||i||':post','a',CASE i%2 WHEN 0 THEN 'expense' ELSE 'income' END,2,'Test','2020-01-15T12:00:00' FROM seq;
 INSERT INTO transactions(id,account_id,type,amount_paise,description,occurred_at)
 SELECT 'T'||i,'b','expense',5,'Test','2020-01-15' FROM seq; COMMIT;`);
 await db.execAsync(triggers.map(r=>r.sql+';').join('\n'));
 const result={n};
 const status=await diagnose(db);
 if(!status.ok) throw Error(status.issue);
 const read=db.getAllAsync;
 const plans=new Set();
 db.getAllAsync=async(sql,...args)=>{
   for(const r of await read('EXPLAIN QUERY PLAN '+sql,...args)) if(/TEMP B-TREE|SCAN o|MATERIALIZE personal/.test(r.detail))plans.add(r.detail);
   return read(sql,...args);
 };
 await overview(db);await monthly(db,date,date);
 db.getAllAsync=read;
 for(const [key,fn] of Object.entries({recent:()=>history(db,null,0,4),page:()=>history(db,'A0',40),totals:()=>totals(db),dashboard:()=>overview(db),month:()=>monthly(db,date,date)})){
   const times=[];
   for(let i=0;i<5;i++){const start=performance.now();await fn();times.push(performance.now()-start)}
   result[key]=+times.sort((a,b)=>a-b)[2].toFixed(2);
 }
 const start=performance.now();
 await post(db,pay('last',n/20,1,0,'A0'));
 result.post=+(performance.now()-start).toFixed(2);
 console.log(JSON.stringify({...result,plans:[...plans]}));
 t.close();
}
async function main(){ for(const n of [1000,10000,50000])await benchmark(n); }
main().catch(error=>{console.error(error);process.exitCode=1;});
