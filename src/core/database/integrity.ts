import type { SQLiteDatabase as DB } from 'expo-sqlite';
import { legacy, versions } from './legacy-schema';

const normalize = (sql:string) => sql.replace(/\s+/g,' ').trim();
async function definitions(db: DB) {
  const rows = await db.getAllAsync<{name:string;sql:string}>(
    "SELECT name,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT GLOB 'sqlite_*'");
  return new Map(rows.map(row => [row.name,normalize(row.sql)]));
}

async function rejectRow(db: DB, label: string, sql: string) {
  const row = await db.getFirstAsync<{id:string}>(sql + ' LIMIT 1');
  if (row) throw new Error(label + ' · ' + row.id);
}

export async function checkLegacy(db: DB, expected: 6|7|8) {
  const objects = await definitions(db);
  for (const [key,sql] of Object.entries(legacy)) {
    if (objects.get(key) !== sql) throw new Error('Missing or modified v6 definition: ' + key);
  }
  const markers = await db.getAllAsync<{version:number;name:string}>(
    'SELECT version,name FROM schema_migrations ORDER BY version');
  if (markers.length !== expected || markers.some((r,i)=>r.version!==i+1 || r.name!==versions[i])) {
    throw new Error('Unexpected migration identity. Expected schema v' + expected);
  }
  if (expected===6 && [...objects.keys()].some(key=>key.startsWith('personal_'))) {
    throw new Error('Unexpected personal schema on v6.');
  }
  for (const key of objects.keys()) {
    if (key !== 'android_metadata' && !Object.hasOwn(legacy, key) && !key.startsWith('personal_') && !(expected===8 && key.startsWith('card_'))) {
      throw new Error('Unexpected schema object: ' + key);
    }
  }
  if (expected === 6) {
    await rejectRow(db, 'Reserved transaction ID on v6', "SELECT id FROM transactions WHERE id GLOB 'personal:*'");
  }
  if(expected===8)await checkWorkflowHistory(db);
  const fk = await db.getFirstAsync<{table:string;rowid:number}>('PRAGMA foreign_key_check');
  if (fk) throw new Error('Foreign key mismatch: '+fk.table+' row '+fk.rowid);
  const check = await db.getFirstAsync<{integrity_check:string}>('PRAGMA integrity_check(1)');
  if (check?.integrity_check !== 'ok') throw new Error('SQLite integrity: '+check?.integrity_check);
  // Signed opening balances and rollover amounts are valid. All amounts must
  // round-trip through JavaScript without fractional paise or precision loss.
  const amounts = {
    accounts: ['opening_balance_paise'],
    transactions: ['amount_paise'],
    account_transfers: ['amount_paise'],
    financial_commitments: ['amount_paise'],
    commitment_payments: ['amount_paise','interest_paid_paise','principal_paid_paise','unapplied_paise'],
    commitment_payment_allocations: ['amount_paise','interest_paid_paise','principal_paid_paise'],
    savings_goals: ['target_amount_paise'],
    savings_contributions: ['amount_paise'],
    budget_allocations: ['limit_paise'],
    budget_periods: ['rollover_in_paise'],
    budget_period_allocations: ['limit_paise','rollover_in_paise'],
    income_plans: ['expected_amount_paise'],
    income_targets: ['target_amount_paise'],
  };
  for (const [table, fields] of Object.entries(amounts)) {
    const invalid = fields.map(field => {
      const signed = field === 'opening_balance_paise' || field === 'rollover_in_paise';
      return `typeof(${field})!='integer' OR ${field} NOT BETWEEN ${signed ? -Number.MAX_SAFE_INTEGER : 0} AND 9007199254740991`;
    });
    await rejectRow(db, 'Invalid paise in ' + table, 'SELECT id FROM ' + table + ' WHERE ' + invalid.join(' OR '));
  }
  await rejectRow(db,'Invalid commitment payment',`SELECT p.id FROM commitment_payments p
    LEFT JOIN transactions t ON t.id=p.transaction_id
    WHERE (p.transaction_id IS NOT NULL AND (t.type!='expense' OR t.amount_paise!=p.amount_paise))
    OR p.interest_paid_paise+p.principal_paid_paise+p.unapplied_paise>p.amount_paise
    OR (SELECT sum(x.amount_paise) FROM commitment_payment_allocations x WHERE x.payment_id=p.id)>p.unapplied_paise`);
  await rejectRow(db,'Invalid savings relationship',`SELECT s.id FROM savings_contributions s
    LEFT JOIN transactions t ON t.id=s.transaction_id
    WHERE s.amount_paise<=0 OR (s.transaction_id IS NOT NULL AND
      (s.amount_paise!=t.amount_paise OR (s.account_id IS NOT NULL AND s.account_id!=t.account_id)))`);
  await rejectRow(db,'Invalid transfer',`SELECT t.id FROM account_transfers t
    JOIN accounts a ON a.id=t.source_account_id JOIN accounts b ON b.id=t.destination_account_id
    WHERE a.type='credit' OR b.type='credit' OR a.currency!=b.currency OR t.source_account_id=t.destination_account_id
    OR (t.supersedes_transfer_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM account_transfers old
      WHERE old.id=t.supersedes_transfer_id AND old.status='voided'))`);
  await rejectRow(db,'Inconsistent budget snapshot',`SELECT p.id FROM budget_periods p
    WHERE p.period_end<p.period_start OR typeof(p.rollover_in_paise)!='integer'
    OR NOT EXISTS(SELECT 1 FROM budget_period_allocations s WHERE s.budget_period_id=p.id
      AND s.allocation_name_snapshot='Overall budget' AND s.rollover_in_paise=p.rollover_in_paise)
    OR EXISTS(SELECT 1 FROM budget_period_allocations s JOIN budget_allocations a ON a.id=s.allocation_id
      WHERE s.budget_period_id=p.id AND a.budget_id!=p.budget_id)`);
}

export async function inspectLedger(db: DB, ddl: string) {
  const objects=await definitions(db);
  const expected=new Set<string>();
  for (const sql of ddl.replace(/^\s*--.*$/gm,'').split(/(?=CREATE (?:UNIQUE )?(?:TABLE|TRIGGER|VIEW|INDEX) )/)) {
    const key=sql.match(/^CREATE (?:UNIQUE )?\w+ (\w+)/)?.[1];
    if (!key) continue;
    expected.add(key);
    if (!objects.has(key)) throw new Error('Missing '+key);
    if (objects.get(key)!==normalize(sql.trim().replace(/;$/,''))) throw new Error('Modified definition: '+key);
  }
  for (const key of objects.keys()) {
    if ((key.startsWith('personal_') || key.startsWith('card_')) && !expected.has(key)) throw new Error('Unexpected personal definition: '+key);
  }
  await rejectRow(db,'Invalid late interest relationship',`SELECT l.transaction_id id FROM personal_late_interest l
    LEFT JOIN personal_postings o ON o.transaction_id=l.transaction_id JOIN budget_periods p ON p.id=l.period_id
    WHERE o.id IS NULL OR o.side!='owe' OR o.interest=0 OR o.day NOT BETWEEN p.period_start AND p.period_end
       OR p.status!='closed' OR l.posted_day<o.day OR date(l.posted_day,'+0 days') IS NOT l.posted_day`);
  await rejectRow(db,'Invalid agreement or revision',`SELECT q.id FROM personal_requests q
    JOIN personal_agreements a ON a.id=q.agreement_id LEFT JOIN personal_revisions r ON r.id=q.id
    WHERE (q.action='open' AND (a.side!=q.side OR a.party_id!=q.party_id OR
      (q.party_id=q.id AND (SELECT name FROM personal_parties WHERE id=q.id) IS NOT q.party_name)))
    OR ((q.action IN ('open','edit','archive','restore'))!=(r.id IS NOT NULL))
    OR (r.id IS NOT NULL AND (r.agreement_id!=q.agreement_id OR r.version!=q.expected_version+1
      OR r.archived!=(q.action='archive')))`);
  await rejectRow(db,'Invalid agreement sequence',`SELECT id FROM (
    SELECT id,expected_version,row_number() OVER(PARTITION BY agreement_id ORDER BY seq) n FROM personal_requests
    ) WHERE n!=expected_version+1`);
  await rejectRow(db,'Incomplete request',`SELECT q.id FROM personal_requests q WHERE
    (SELECT count(*) FROM personal_operations o WHERE o.request_id=q.id)!=
      CASE q.action WHEN 'replace' THEN 2 WHEN 'reverse' THEN 1 WHEN 'open' THEN 1 WHEN 'pay' THEN 1 ELSE 0 END`);
  await rejectRow(db,'Movement mismatch',`SELECT o.id FROM personal_postings o
    LEFT JOIN transactions t ON t.id=o.transaction_id JOIN accounts a ON a.id=o.account_id
    WHERE t.id IS NULL OR t.id!='personal:'||o.id OR t.account_id!=o.account_id
    OR a.type='credit' OR a.currency!='INR' OR t.amount_paise!=o.principal+o.interest
    OR t.occurred_at!=o.day||'T12:00:00' OR t.category_id IS NOT NULL
    OR (t.type=o.normal_type)!=(o.role!='reversal')`);
  await rejectRow(db,'Invalid split or correction lineage',`SELECT o.id FROM personal_operations o
    JOIN personal_requests q ON q.id=o.request_id LEFT JOIN personal_operations old ON old.id=q.original_id
    WHERE o.agreement_id!=q.agreement_id OR o.day!=q.day
    OR (old.id IS NOT NULL AND (old.role='reversal' OR old.agreement_id!=o.agreement_id OR old.day>o.day
      OR old.kind!=o.kind OR (SELECT seq FROM personal_requests WHERE id=old.request_id)>=q.seq))
    OR (o.role='reversal' AND (o.reverses IS NOT q.original_id OR o.account_id!=old.account_id
      OR o.principal!=old.principal OR o.interest!=old.interest))
    OR (o.role!='reversal' AND (o.principal!=q.principal OR o.interest!=q.interest OR o.account_id IS NOT q.account_id
      OR (o.role='replacement')!=(q.action='replace') OR q.action NOT IN ('open','pay','replace')
      OR (q.action='open' AND o.kind!='advance') OR (q.action='pay' AND o.kind!='payment')))`);
  await rejectRow(db,'Invalid components',`SELECT o.id FROM personal_operations o LEFT JOIN (
    SELECT operation_id,sum(amount_paise) gross FROM personal_component_events GROUP BY operation_id
    ) c ON c.operation_id=o.id WHERE c.gross IS NOT (o.principal+o.interest)*CASE o.role WHEN 'reversal' THEN -1 ELSE 1 END`);
  await rejectRow(db,'Negative historical principal','SELECT id FROM personal_running WHERE balance<0');
  await rejectRow(db,'Orphan personal movement',`SELECT t.id FROM transactions t WHERE t.id GLOB 'personal:*'
    AND NOT EXISTS(SELECT 1 FROM personal_operations o WHERE o.transaction_id=t.id)`);
  await rejectRow(db,'Cross-domain transaction',`SELECT transaction_id id FROM personal_operations WHERE transaction_id IN
    (SELECT transaction_id FROM commitment_payments UNION SELECT transaction_id FROM savings_contributions)`);
}

// A schema change after initialization invalidates the attestation.
const verified = new WeakMap<DB,{version:number;definitions:string}>();
async function identity(db: DB) {
  return JSON.stringify(await db.getAllAsync("SELECT name,sql FROM sqlite_master WHERE name GLOB 'personal_*' OR name GLOB 'card_*' ORDER BY name"));
}
export async function verifyBacking(db: DB, remember = true) {
  const value=(await db.getFirstAsync<{schema_version:number}>('PRAGMA schema_version'))?.schema_version;
  if (value===undefined) throw new Error('Cannot verify database schema.');
  const previous=verified.get(db);
  if (!remember && previous?.version===value) return;
  const definitions=await identity(db);
  if (!remember && previous?.definitions!==definitions) throw new Error('Database schema changed. Reopen FINASTA.');
  verified.set(db,{version:value,definitions});
}

async function checkWorkflowHistory(db:DB){
  await rejectRow(db,'Invalid change history',`SELECT id FROM change_logs
    WHERE entity_type IN ('entry','receipt','terms','saving','emi-state','allocation')
    AND ((new_values_json IS NOT NULL AND json_valid(new_values_json)=0)
      OR (old_values_json IS NOT NULL AND json_valid(old_values_json)=0))`);
  await rejectRow(db,'Invalid receipt link',`SELECT j.id FROM change_logs j
    LEFT JOIN transactions t ON t.id=j.entity_id LEFT JOIN accounts a ON a.id=t.account_id
    WHERE j.entity_type='receipt' AND j.new_values_json IS NOT NULL
      AND j.rowid=(SELECT max(rowid) FROM change_logs WHERE entity_type='receipt' AND entity_id=j.entity_id)
      AND (t.type IS NOT 'income' OR a.type='credit' OR t.amount_paise IS NOT json_extract(j.new_values_json,'$.amount')
        OR substr(t.occurred_at,1,10) IS NOT json_extract(j.new_values_json,'$.day')
        OR NOT EXISTS(SELECT 1 FROM income_plans WHERE id=json_extract(j.new_values_json,'$.plan'))
        OR NOT EXISTS(SELECT 1 FROM change_logs WHERE entity_type='entry' AND entity_id=t.id AND action='created')
        OR EXISTS(SELECT 1 FROM personal_operations WHERE transaction_id=t.id))`);
  await rejectRow(db,'Invalid forecast history',`SELECT id FROM change_logs WHERE entity_type='terms' AND (
    json_extract(old_values_json,'$.id') IS NOT entity_id
    OR json_type(old_values_json,'$.expected_amount_paise') IS NOT 'integer'
    OR date(json_extract(new_values_json,'$.day'),'+0 days') IS NULL
    OR NOT EXISTS(SELECT 1 FROM income_plans WHERE id=entity_id))`);

  // Replay only goals with corrections. Base rows remain unchanged.
  const events=await db.getAllAsync<{id:string;entity_id:string;new_values_json:string;old_values_json:string|null}>(
    "SELECT id,entity_id,new_values_json,old_values_json FROM change_logs WHERE entity_type='saving' ORDER BY rowid");
  if(!events.length)return;
  const rows=await db.getAllAsync<{id:string;goal_id:string;amount_paise:number;contributed_at:string}>(
    "SELECT id,goal_id,amount_paise,contributed_at FROM savings_contributions WHERE goal_id IN (SELECT entity_id FROM change_logs WHERE entity_type='saving')");
  const goals=await db.getAllAsync<{id:string}>('SELECT id FROM savings_goals');
  const balances=new Map(goals.map(g=>[g.id,new Map<string,number>()]));
  const active=new Map(rows.map(r=>[r.id,r]));
  for(const event of events){
    const next=JSON.parse(event.new_values_json);
    const old=event.old_values_json&&JSON.parse(event.old_values_json);
    const prior=active.get(next.original);
    const amount=next.amount_paise;
    if(!balances.has(event.entity_id)||next.id!==event.id||!Number.isSafeInteger(amount)||
      !Number.isSafeInteger(next.delta)||amount-(prior?.amount_paise??0)!==next.delta||
      (prior?(prior.id!==old?.id||prior.goal_id!==event.entity_id||old.amount_paise!==prior.amount_paise||
        (next.reversed?amount!==0:Math.sign(amount)!==Math.sign(prior.amount_paise))):
        (old||next.original!==next.id||amount>=0||next.reversed)))throw Error('Invalid savings correction.');
    if(next.reversed)active.delete(next.original);
    else active.set(next.original,{...next,goal_id:event.entity_id});
  }
  for(const r of active.values()){
    const days=balances.get(r.goal_id)!;
    const day=r.contributed_at.slice(0,10);
    const value=(days.get(day)??0)+r.amount_paise;
    if(!Number.isSafeInteger(value))throw Error('Invalid savings amount.');
    days.set(day,value);
  }
  for(const days of balances.values()){
    let total=0;
    for(const day of [...days.keys()].sort()){
      total+=days.get(day)!;
      if(!Number.isSafeInteger(total)||total<0)throw Error('Invalid savings balance.');
    }
  }
}
