import type { SQLiteDatabase as DB } from 'expo-sqlite';

export type Change = { entity_id:string; old_values_json:string|null; new_values_json:string|null;
  changed_at:string; change_reason:string|null; action:string; id:string };

export async function logChange(db:DB, kind:string, key:string, before:unknown, after:unknown, reason='', request?:string) {
  await db.runAsync(`INSERT INTO change_logs
    (id,entity_type,entity_id,action,old_values_json,new_values_json,change_reason)
    VALUES(coalesce(?,lower(hex(randomblob(16)))),?,?,?,?,?,?)`,
    request ?? null,kind,key,after==null?'deleted':before==null?'created':'updated',
    before==null?null:JSON.stringify(before), after==null?null:JSON.stringify(after), reason.trim()||null);
}

export function changes(db:DB,kind:string,key?:string,limit=20) {
  return db.getAllAsync<Change>(`SELECT * FROM change_logs WHERE entity_type=?
    ${key===undefined?'':'AND entity_id=?'} ORDER BY rowid DESC LIMIT ?`,
    kind,...(key===undefined?[]:[key]),limit);
}

export function currentValue(kind:string,id:string) {
  return `(SELECT new_values_json FROM change_logs WHERE entity_type='${kind}' AND entity_id=${id} ORDER BY rowid DESC LIMIT 1)`;
}

export function today() {
  const d=new Date();
  return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);
}

export const methods = ['Cash','UPI','Debit card','Credit card','Bank transfer','Other'];
export async function entrySnapshot(db:DB,id:string) {
  return db.getFirstAsync<{id:string;type:string;notes:string;payment_method:string|null;revision:string|null;
    receipt:string|null;account_id:string;amount_paise:number;occurred_at:string}>(`
    SELECT t.*,a.name account,c.name category,
      json_extract(${currentValue('entry','t.id')},'$.notes') notes,
      (SELECT id FROM change_logs WHERE entity_type='entry' AND entity_id=t.id ORDER BY rowid DESC LIMIT 1) revision,
      ${currentValue('receipt','t.id')} receipt
    FROM transactions t JOIN accounts a ON a.id=t.account_id LEFT JOIN categories c ON c.id=t.category_id WHERE t.id=?`,id);
}

export async function checkEntry(db:DB,id:string,expected?:string|null) {
  const old=await entrySnapshot(db,id);
  if(!old || (expected!==undefined && expected!==old.revision)) throw Error('Entry changed. Refresh Activity.');
  if(old.receipt) throw Error('Unlink this receipt in Income plans first.');
  if(await db.getFirstAsync('SELECT id FROM savings_contributions WHERE transaction_id=?',id))
    throw Error('This historical transaction has a savings link.');
  return old;
}

export async function recordEntry(db:DB,id:string,method?:string,notes?:string,old?:Awaited<ReturnType<typeof checkEntry>>,reason?:string) {
  if(method!==undefined && method!==old?.payment_method) {
    const row=await db.getFirstAsync<{type:string}>('SELECT type FROM accounts WHERE id=(SELECT account_id FROM transactions WHERE id=?)',id);
    if(method && (!methods.includes(method) || (method==='Credit card')!==(row?.type==='credit')))
      throw Error('Use Credit card only with a credit account.');
  }
  const next=await entrySnapshot(db,id);
  if(!next)throw Error('Entry unavailable.');
  await logChange(db,'entry',id,old,{...next,notes:notes?.trim()??old?.notes??''},reason);
}
