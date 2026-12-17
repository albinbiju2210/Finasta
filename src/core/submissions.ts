import type { SQLiteDatabase as DB } from 'expo-sqlite';
import { sha256 } from 'js-sha256';
import { transaction } from './database/ownership';
import { createTransaction, type CreateTransactionInput } from './transaction-service';
import { createAccountTransfer, type AccountTransferInput } from './account-transfers';

import { recordCard, type CardInput } from './card-service';

export type Submission =
  | { kind:'card'; input:CardInput }
  | { kind: 'entry'; input: CreateTransactionInput }
  | { kind: 'transfer'; input: AccountTransferInput };
export type Ticket = { id: string; command: Submission; result?: string };
type Kind = Submission['kind'];
const active = (kind: Kind,card?:string) => 'submit.active.' + kind + (kind==='card'?'.'+card:'');
const slot=(command:Submission)=>active(command.kind,command.kind==='card'?command.input.card:undefined);
const receipt = (id: string) => 'submit.receipt.' + id;
const fingerprint = (c: Submission) => sha256(JSON.stringify([c.kind, Object.entries(c.input)
  .filter(([,v]) => v !== undefined).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0)]));

async function read<T>(db: DB, key: string): Promise<T | null> {
  const row = await db.getFirstAsync<{value_json:string}>('SELECT value_json FROM app_settings WHERE key=?', key);
  return row ? JSON.parse(row.value_json) : null;
}
export function outstanding(db: DB, kind: Kind,card?:string) {
  return transaction(db, tx => read<Ticket>(tx, active(kind,card)));
}

// Reserve before posting. Only explicit acknowledgement/discard releases this
// slot. Matching content never deduplicates two separately acknowledged saves.
export function reserve(db: DB, command: Submission): Promise<Ticket> {
  return transaction(db, async tx => {
    const key = slot(command);
    const existing = await read<Ticket>(tx, key);
    if (existing) {
      if (fingerprint(existing.command) !== fingerprint(command)) throw Error('Review your previous submission first.');
      return existing;
    }
    const row = await tx.getFirstAsync<{id:string}>('SELECT lower(hex(randomblob(16))) AS id');
    if (!row) throw Error('Cannot reserve an operation.');
    const ticket = { id: row.id, command };
    await tx.runAsync('INSERT INTO app_settings(key,value_json) VALUES (?,?)',key,JSON.stringify(ticket));
    return ticket;
  });
}

export function commitOnce(db: DB, ticket: Ticket): Promise<string> {
  return transaction(db, async tx => {
    const {id,command} = ticket;
    const hash = fingerprint(command);
    const previous = await read<{hash:string;result:string}>(tx,receipt(id));
    if (previous) {
      if (previous.hash !== hash) throw Error('Operation identity conflicts with another entry.');
      return previous.result;
    }
    const current = await read<Ticket>(tx,slot(command));
    if (current?.id !== id || current.result || fingerprint(current.command) !== hash) {
      throw Error('Submission changed. Reopen to review.');
    }
    const result = command.kind === 'entry'
      ? await createTransaction(tx, command.input)
      : command.kind==='card' ? await recordCard(tx,id,command.input)
      : await createAccountTransfer(tx, command.input);
    await tx.runAsync('INSERT INTO app_settings(key,value_json) VALUES (?,?)',
      receipt(id),JSON.stringify({ hash,result }));
    const change = await tx.runAsync('UPDATE app_settings SET value_json=? WHERE key=?',
      JSON.stringify({id,command,result}),slot(command));
    if (change.changes !== 1) throw Error('Submission state lost.');
    return result;
  });
}

export function acknowledgeSubmission(db: DB, ticket: Ticket) {
  return transaction(db, async tx => {
    const key = slot(ticket.command);
    const current = await read<Ticket>(tx,key);
    if (current?.id !== ticket.id || current.result !== ticket.result) throw Error('Save state changed. Reopen to check.');
    await tx.runAsync('DELETE FROM app_settings WHERE key=?',key);
  });
}
