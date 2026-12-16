import type { SQLiteDatabase as DB } from 'expo-sqlite';
import { post, prepareCommand, type Command } from './personal';
import { statement, transaction } from './database/ownership';
import { reportSource } from './report-source';

type Intent = {
  id:string; command:string; identity_json:string; committed:string|null;
  person:string; account:string|null; old_account:string|null; old_principal:number|null;
  old_interest:number|null; operation:string|null; side:string;
};

// One unresolved confirmation per local ledger. A committed request and its
// operations are the receipt, so there is no post-commit status update to lose.
export async function pending(db: DB) {
  const record = await db.getFirstAsync<Intent>(`
    SELECT p.*,q.id committed,coalesce(person.name,json_extract(p.command,'$.name')) person,
      coalesce(a.side,json_extract(p.command,'$.side')) side,
      acc.name account,prior.name old_account,old.principal old_principal,old.interest old_interest,
      (SELECT id FROM personal_operations WHERE request_id=p.id ORDER BY role LIMIT 1) operation
    FROM personal_pending p LEFT JOIN personal_requests q ON q.id=p.id
    LEFT JOIN personal_agreements a ON a.id=json_extract(p.identity_json,'$.agreement_id')
    LEFT JOIN personal_parties person ON person.id=coalesce(a.party_id,json_extract(p.identity_json,'$.party_id'))
    LEFT JOIN accounts acc ON acc.id=json_extract(p.identity_json,'$.account_id')
    LEFT JOIN personal_operations old ON old.id=json_extract(p.identity_json,'$.original_id')
    LEFT JOIN accounts prior ON prior.id=old.account_id WHERE slot=1`);
  if (!record) return null;
  const command = JSON.parse(record.command) as Command;
  const identity = prepareCommand(command);
  if (record.id!==identity.id || record.identity_json!==JSON.stringify(identity)) {
    throw new Error('Saved confirmation is inconsistent. Posting disabled.');
  }
  if (record.committed) {
    const saved = await db.getFirstAsync<typeof identity>('SELECT * FROM personal_requests WHERE id=?',record.id);
    if (!saved || (Object.keys(identity) as (keyof typeof identity)[]).some(k=>identity[k]!==saved[k])) {
      throw new Error('Saved confirmation does not match its receipt.');
    }
  }
  // Expo can mask a trigger message while finalizing a failed statement.
  // Reconstruct the explanation for the saved draft, including after restart.
  let issue = '';
  if (!record.committed && command.action !== 'open') {
    const agreement = await db.getFirstAsync<{version:number;outstanding:number;opened:string;due:string|null}>(
      'SELECT version,outstanding,opened,due FROM personal_balances WHERE id=?',command.agreement);
    if (!agreement || agreement.version!==command.version) {
      issue = 'This agreement changed. Discard this draft and review the latest history.';
    } else if (command.action==='pay' && command.principal>0) {
      const row=await db.getFirstAsync<{before:number;later:number|null}>(`
        SELECT coalesce((SELECT balance FROM personal_running WHERE agreement_id=? AND day<=?
          ORDER BY day DESC,expected_version DESC, id ASC LIMIT 1),0) AS before,
          (SELECT min(balance) FROM personal_running WHERE agreement_id=? AND day>?) AS later`,
        command.agreement,command.date,command.agreement,command.date);
      if (row && Math.min(row.before,row.later ?? row.before)<command.principal) {
        issue = 'This payment exceeds the principal available on that date or would make a later balance negative. Discard the draft and check the date and amount.';
      }
    }
  }
  const actionLabel = {open:record.side==='owe'?'Borrowing':'Lending',pay:record.side==='owe'?'Repayment':'Collection',
    reverse:'Reversal',replace:'Correction',edit:'Agreement update',archive:'Archive',restore:'Restore'}[command.action];
  return {...record, command, identity, issue, actionLabel};
}

export async function reserve(db: DB, command: Command) {
  if (await reportSource(db)!=='personal_report_entries') throw new Error('Ledger unavailable.');
  const identity=JSON.stringify(prepareCommand(command));
  await statement(db,`INSERT INTO personal_pending(slot,id,command,identity_json)
    VALUES(1,?,?,?) ON CONFLICT(slot) DO NOTHING`,command.key,JSON.stringify(command),identity);
  if ((await pending(db))?.identity_json!==identity) throw new Error('Review the previous confirmation first.');
}

export async function resume(db: DB, key: string) {
  return transaction(db, async tx=>{
    const item=await pending(tx);
    if (!item || item.id!==key) throw new Error('Confirmation changed. Refresh before retrying.');
    if (item.committed) return item.identity.agreement_id;
    return post(tx,item.command);
  });
}

// Compare-and-delete. A concurrent commit cannot be dismissed as an unposted draft.
export async function acknowledge(db: DB, key: string, committed: boolean) {
  const result=await statement(db,`DELETE FROM personal_pending WHERE slot=1 AND id=?
    AND EXISTS(SELECT 1 FROM personal_requests WHERE id=?)=?`,key,key,Number(committed));
  if (result.changes!==1) throw new Error('Confirmation changed. Refresh to see the current result.');
}
