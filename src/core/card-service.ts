import type { SQLiteDatabase as DB } from 'expo-sqlite';
import { cardBooks,cardDay,replay } from './database/cards';
import { verifyPostedBalances } from './account-balances';
import { requireOpenSpending } from './closed-spending';
import { root } from './database/ownership';
import { reportSource } from './report-source';

export type CardInput = {
  card:string; action:'opening'|'payment'|'refund'|'reverse'|'statement';
  amountPaise:number; occurredAt:string; description:string;
  funding?:string; original?:string; due?:string; ceiling?:number;
};

export async function readCard(db:DB,id:string) {
  await reportSource(db);
  const book=(await cardBooks(db)).get(id) ?? replay([]);
  const funding=await db.getAllAsync<{id:string;name:string}>(
    "SELECT id,name FROM accounts WHERE type IN ('cash','bank','wallet') AND archived_at IS NULL ORDER BY name");
  return {book,funding};
}

// Called by commitOnce inside the same transaction as the durable receipt.
export async function recordCard(tx:DB,id:string,input:CardInput) {
  if(root(tx)===tx) throw Error('Card posting requires an owned transaction.');
  await reportSource(tx);
  const {card,action,amountPaise:amount,occurredAt:day,due,ceiling,original,funding}=input;
  if(!cardDay(day) || !Number.isSafeInteger(amount) || amount<0 ||
     (!amount && action!=='opening' && action!=='statement') ||
     (ceiling!==undefined && (!Number.isSafeInteger(ceiling)||ceiling<0)))
    throw Error('Card amount or date is invalid.');
  const account=await tx.getFirstAsync("SELECT id FROM accounts WHERE id=? AND type='credit' AND archived_at IS NULL",card);
  if(!account) throw Error('Card is missing or archived.');
  const {book,funding:sources}=await readCard(tx,card);
  if(action==='opening' && book.anchor) throw Error('Card opening already confirmed.');
  if(action==='payment' && !sources.some(a=>a.id===funding)) throw Error('Card funding account is unavailable.');
  if(action==='statement' && book.statements.some(s=>s.day===day)) throw Error('Card closing date already exists.');
  const parent=book.rows.find(e=>e.id===original);
  if(action==='refund' || (action==='reverse' && parent?.kind!=='payment')) await requireOpenSpending(tx,day);
  if(action==='reverse' && parent?.kind==='purchase') await requireOpenSpending(tx,parent.day);
  if(action==='reverse' && parent?.kind==='refund') await requireOpenSpending(tx,parent.day);
  if(action==='reverse' && parent?.kind==='payment' && !sources.some(a=>a.id===parent.funding))
    throw Error('Card payment source is archived.');
  await tx.runAsync(`INSERT INTO card_events(id,card,kind,day,amount,funding,original,due,ceiling,description)
    VALUES(?,?,?,?,?,?,?,?,?,?)`,id,card,action,day,amount,funding??null,original??null,due??null,ceiling??null,input.description);
  await verifyPostedBalances(tx);
  return id;
}
