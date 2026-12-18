const test=require('node:test');
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {setup}=require('../scripts/ledger-fixture.cjs');
const {createSession}=require('../src/intelligence/session.ts');
const {parseCommand,amount}=require('../src/intelligence/commands.ts');
const {snapshot,eraseHistory,withClearedHistory}=require('../src/intelligence/history.ts');
const {empty,update}=require('../src/intelligence/conversation.ts');
const {protectChats,unlockChats,storageKind}=require('../src/intelligence/protected-chats.ts');
const {seal}=require('../src/core/backup-security.ts');
const day='2026-03-16';
const random=async n=>randomBytes(n);
const secret=randomBytes(24).toString('hex');
const state=update(empty(),{type:'answer',turn:{question:'Synthetic private query',asked:1,answered:2,message:'Private result',response:null}});
function storage(value=null){
  return {readHistory:()=>value,storeHistory:x=>{value=x;}};
}
test('INR amounts retain exact value and foreign or unfamiliar units do not produce drafts',async t=>{
 const db=await setup(t),s=createSession(db,Date.now,()=>day);
 for(const value of ['₹300','Rs. 300','INR 300','300 rupees']){
   const command='Spent '+value+' on food';
   assert.equal(amount(parseCommand(command,day).amount),30000);
   assert.equal((await s.send(command)).proposal.title,'Add expense');
   s.reset();
 }
 for(const value of ['300 bucks','$300','300 dollars','€50','50 euros','£20','20 pounds','50 ZZZ','300 blorps','ABC 300','ten blorps','20 quid','300 ₽','300 yuan','300 tokens','300 paise']){
   const command='Spent '+value+' on food';
   assert.equal(parseCommand(command,day),undefined,command);
   assert.equal((await s.send(command)).proposal,undefined,command);
   assert.equal((await s.send('Confirm')).reference,undefined);
 }
 for(const correction of ['Actually 350 bucks','Actually 350 credits','Use 350 euros','amount: 3.50 dinars']){
   await s.send('Spent 300 on food');
   const p=(await s.send('a')).proposal;
   assert.ok(p.confirm);
   assert.ok(!(await s.send(correction)).proposal?.confirm);
   assert.equal((await s.send('Confirm','Month to date',p.id)).reference,undefined);
   s.reset();
 }
 assert.equal((await db.getFirstAsync('SELECT count(*) n FROM transactions')).n,0);
});
test('ambiguous financial language never turns into an ordinary confirmed entry',async t=>{
 const db=await setup(t),s=createSession(db,Date.now,()=>day);
 for(const phrase of ['I paid 50 for a credit purchase','I was fronted 200 by Sam','I loaned 100 to Maya','I received 100 principal','Paid 100 in finance charges','Paid back 100 plus card interest','I paid 200 on card','I paid 200 toward a card purchase','Received 200 chargeback','Moved 300 to Bank','I stashed 100 for savings','I borrowed 100 with interest','I transferred 300 to my savings goal']){
   const r=await s.send(phrase);
   assert.equal(r.proposal,undefined,phrase);
   assert.ok(r.message);
   assert.equal((await s.send('Confirm')).reference,undefined);
 }
 assert.equal((await db.getFirstAsync('SELECT count(*) n FROM transactions')).n,0);
});
test('existing backup cipher protects chats and refuses wrong keys, corruption and incompatible payloads',async()=>{
 const old=snapshot(state),store=storage(old);
 assert.equal(storageKind(null),'off');
 assert.equal(storageKind(old),'legacy');
 assert.throws(()=>storageKind('{bad'));
 await assert.rejects(protectChats(store,old,state,secret,'',random,()=>true));
 assert.equal(store.readHistory(),old);
 const next=await protectChats(store,old,state,secret,secret,random,()=>true);
 assert.equal(storageKind(next),'locked');
 assert.ok(!next.includes('Synthetic')&&!next.includes(secret)&&!next.includes('Private'));
 assert.deepEqual(await unlockChats(next,secret),state);
 await assert.rejects(unlockChats(next,secret+'x'));
 await assert.rejects(unlockChats(old,secret));
 const damaged=JSON.parse(next);
 damaged.ciphertext=(damaged.ciphertext[0]==='0'?'1':'0')+damaged.ciphertext.slice(1);
 await assert.rejects(unlockChats(JSON.stringify(damaged),secret));
 damaged.header.format=999;
 await assert.rejects(unlockChats(JSON.stringify(damaged),secret));
 await assert.rejects(unlockChats(await seal(old,secret,secret,random),secret));
 const deleted=update(state,{type:'delete'});
 const saved=await protectChats(store,next,deleted,secret,secret,random,()=>true);
 assert.deepEqual(await unlockChats(saved,secret),empty());
 eraseHistory(store);
 assert.equal(store.readHistory(),null);
 const restarted=await protectChats(store,null,empty(),secret,secret,random,()=>true);
 assert.deepEqual(await unlockChats(restarted,secret),empty());
});
test('cancelled writes, concurrent erasure, failed storage and interrupted restore fail closed',async()=>{
 const store=storage('old');
 await assert.rejects(protectChats(store,'old',state,secret,secret,random,()=>false));
 assert.equal(store.readHistory(),'old');
 const write=protectChats(store,'old',state,secret,secret,random,()=>true);
 await assert.rejects(withClearedHistory(store,async()=>{throw Error('interrupted');}));
 await assert.rejects(write);
 assert.equal(store.readHistory(),null);
 await assert.rejects(protectChats({...store,storeHistory:()=>{}},null,state,secret,secret,random,()=>true));
 assert.equal(store.readHistory(),null);
});

test('native SDK 58 adapter finishes a write before verification or erasure',async()=>{
 const ts=require('typescript');
 const source=require('fs').readFileSync(require.resolve('../src/intelligence/chat-store.ts'),'utf8');
 const out=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
 let contents=null;
 class File {
  get exists(){return contents!==null;}
  create(){contents='';}
  delete(){contents=null;}
  textSync(){return contents;}
  async write(value){await Promise.resolve();contents=value;}
  writeSync(value){contents=value;}
 }
 const adapter={};
 new Function('require','exports',out.outputText)(name=>{
   assert.equal(name,'expo-file-system');
   return {File,Paths:{document:'synthetic'}};
 },adapter);
 assert.equal(adapter.readHistory(),null);
 const value=await protectChats(adapter,null,state,secret,secret,random,()=>true);
 assert.equal(adapter.readHistory(),value);
 eraseHistory(adapter);
 await Promise.resolve();
 assert.equal(adapter.readHistory(),null);
});
