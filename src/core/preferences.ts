import type { SQLiteDatabase as DB } from 'expo-sqlite';
import { transaction } from './database/ownership';

export async function preferredAccount(db:DB){
  const row=await db.getFirstAsync<{id:string}>(`SELECT a.id FROM app_settings s
    JOIN accounts a ON json_quote(a.id)=s.value_json
    WHERE s.key='entry.account' AND a.archived_at IS NULL AND a.type!='credit'`);
  return row?.id??'';
}

export function setPreferredAccount(db:DB,id:string){
  return transaction(db,async tx=>{
    if(id&&!await tx.getFirstAsync("SELECT 1 FROM accounts WHERE id=? AND archived_at IS NULL AND type!='credit'",id))
      throw Error('Select an active cash, bank or wallet account.');
    await tx.runAsync(`INSERT INTO app_settings(key,value_json) VALUES('entry.account',?)
      ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=CURRENT_TIMESTAMP`,JSON.stringify(id));
  });
}
