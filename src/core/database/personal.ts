import type { SQLiteDatabase } from 'expo-sqlite';
import { setState } from '../report-source';
import { checkLegacy, inspectLedger, verifyBacking } from './integrity';
import { install } from './ownership';

const immutable = ['personal_requests', 'personal_parties', 'personal_agreements',
  'personal_revisions', 'personal_operations'].map(table => `
  CREATE TRIGGER ${table}_immutable BEFORE UPDATE ON ${table}
  BEGIN SELECT RAISE(ABORT,'Personal history cannot be edited'); END;
  CREATE TRIGGER ${table}_retain BEFORE DELETE ON ${table}
  BEGIN SELECT RAISE(ABORT,'Personal history cannot be deleted'); END;
  CREATE TRIGGER ${table}_prevent_replace BEFORE INSERT ON ${table}
  WHEN EXISTS(SELECT 1 FROM ${table} WHERE id=NEW.id)
  BEGIN SELECT RAISE(ABORT,'Duplicate financial identifier'); END;
`).join('\n');

const amount = (name: string) => `${name} INTEGER NOT NULL CHECK(typeof(${name})='integer'
  AND ${name} BETWEEN 0 AND 9007199254740991)`;
const valid = (name: string) => `length(${name})=10 AND date(${name},'+0 days') IS ${name}`;

const schema = `
CREATE TABLE personal_requests(
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT UNIQUE NOT NULL CHECK(length(trim(id))>0),
  action TEXT NOT NULL CHECK(action IN ('open','pay','reverse','replace','edit','archive','restore')),
  agreement_id TEXT NOT NULL REFERENCES personal_agreements(id) DEFERRABLE INITIALLY DEFERRED,
  party_id TEXT REFERENCES personal_parties(id) DEFERRABLE INITIALLY DEFERRED,
  party_name TEXT, side TEXT CHECK(side IN ('owe','lent')),
  account_id TEXT REFERENCES accounts(id) ON DELETE RESTRICT,
  original_id TEXT REFERENCES personal_operations(id) ON DELETE RESTRICT,
  day TEXT NOT NULL CHECK(${valid('day')}),
  due TEXT CHECK(due IS NULL OR (${valid('due')})),
  notes TEXT NOT NULL, reason TEXT NOT NULL,
  ${amount('principal')}, ${amount('interest')},
  expected_version INTEGER NOT NULL CHECK(typeof(expected_version)='integer' AND expected_version>=0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK(principal+interest<=9007199254740991),
  CHECK((action IN ('open','pay','replace'))=(account_id IS NOT NULL)),
  CHECK((action IN ('open','pay','replace'))=(principal+interest>0)),
  CHECK((action IN ('reverse','replace'))=(original_id IS NOT NULL)),
  CHECK(original_id IS NULL OR length(trim(reason))>0),
  CHECK(action!='open' OR (id=agreement_id AND party_id IS NOT NULL AND side IS NOT NULL
    AND principal>0 AND interest=0 AND expected_version=0)),
  CHECK(action='open' OR (party_id IS NULL AND party_name IS NULL AND side IS NULL))
);
CREATE INDEX personal_recent ON personal_requests(day DESC,seq DESC);
CREATE UNIQUE INDEX personal_request_version ON personal_requests(agreement_id,expected_version);
CREATE TABLE personal_parties(
  id TEXT PRIMARY KEY NOT NULL REFERENCES personal_requests(id),
  name TEXT NOT NULL CHECK(length(trim(name))>0)
);
CREATE INDEX personal_names ON personal_parties(name COLLATE NOCASE);
CREATE TABLE personal_agreements(
  id TEXT PRIMARY KEY NOT NULL REFERENCES personal_requests(id),
  party_id TEXT NOT NULL REFERENCES personal_parties(id),
  side TEXT NOT NULL CHECK(side IN ('owe','lent'))
);
CREATE INDEX personal_people ON personal_agreements(party_id,side);
CREATE TABLE personal_revisions(
  id TEXT PRIMARY KEY NOT NULL REFERENCES personal_requests(id),
  agreement_id TEXT NOT NULL REFERENCES personal_agreements(id),
  version INTEGER NOT NULL, due TEXT, notes TEXT NOT NULL,
  archived INTEGER NOT NULL CHECK(archived IN (0,1)),
  UNIQUE(agreement_id,version)
);
CREATE INDEX personal_due ON personal_revisions(archived,due);
CREATE TABLE personal_operations(
  id TEXT PRIMARY KEY NOT NULL,
  request_id TEXT NOT NULL REFERENCES personal_requests(id),
  agreement_id TEXT NOT NULL REFERENCES personal_agreements(id),
  kind TEXT NOT NULL CHECK(kind IN ('advance','payment')),
  role TEXT NOT NULL CHECK(role IN ('post','reversal','replacement')),
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  day TEXT NOT NULL, ${amount('principal')}, ${amount('interest')},
  reverses TEXT UNIQUE REFERENCES personal_operations(id) ON DELETE RESTRICT,
  transaction_id TEXT NOT NULL UNIQUE REFERENCES transactions(id) DEFERRABLE INITIALLY DEFERRED,
  UNIQUE(request_id,role),
  CHECK((role='reversal')=(reverses IS NOT NULL)),
  CHECK(id=request_id||':'||role AND transaction_id='personal:'||id),
  CHECK(principal+interest BETWEEN 1 AND 9007199254740991),
  CHECK(kind='payment' OR interest=0)
);
CREATE INDEX personal_history ON personal_operations(agreement_id,day,id);
CREATE TABLE personal_pending(
  slot INTEGER PRIMARY KEY CHECK(slot=1),
  id TEXT UNIQUE NOT NULL,
  command TEXT NOT NULL,
  identity_json TEXT NOT NULL,
  saved_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE personal_late_interest(
  transaction_id TEXT NOT NULL REFERENCES transactions(id),
  period_id TEXT NOT NULL REFERENCES budget_periods(id),
  posted_day TEXT NOT NULL,
  PRIMARY KEY(transaction_id,period_id)
);
CREATE INDEX personal_late_period ON personal_late_interest(period_id);
CREATE INDEX personal_accounts ON personal_operations(account_id,day);

-- Components are immutable projections of one checked split, never separately posted.
CREATE VIEW personal_component_events AS
 SELECT id AS operation_id,agreement_id,day,'principal' AS component,
   CASE WHEN role='reversal' THEN -principal ELSE principal END AS amount_paise
 FROM personal_operations WHERE principal>0
 UNION ALL SELECT id,agreement_id,day,'interest',
   CASE WHEN role='reversal' THEN -interest ELSE interest END
 FROM personal_operations WHERE interest>0;

CREATE VIEW personal_postings AS
 SELECT o.*,a.side,p.name,
   CASE WHEN (a.side='owe')=(o.kind='advance') THEN 'income' ELSE 'expense' END AS normal_type,
   CASE WHEN a.side='owe' THEN 'expense' ELSE 'income' END AS interest_type,
   CASE WHEN o.role='reversal' THEN -o.interest ELSE o.interest END AS adjustment,
   CASE WHEN o.role='reversal' THEN 'Reversal · ' WHEN o.role='replacement' THEN 'Correction · ' ELSE '' END ||
   CASE WHEN o.kind='advance' THEN CASE WHEN a.side='owe' THEN 'Borrowed' ELSE 'Lent' END
        WHEN a.side='owe' THEN 'Repayment' ELSE 'Collection' END AS label
 FROM personal_operations o JOIN personal_agreements a ON a.id=o.agreement_id
 JOIN personal_parties p ON p.id=a.party_id;

-- Gross direction stays on transactions. Reports use economic direction and signed interest.
CREATE VIEW personal_report_entries AS
 SELECT t.id,t.account_id,t.category_id,t.type,t.amount_paise,t.occurred_at
 FROM transactions t WHERE NOT EXISTS(SELECT 1 FROM personal_operations o WHERE o.transaction_id=t.id)
 UNION ALL
 SELECT o.transaction_id,o.account_id,NULL,CASE a.side WHEN 'owe' THEN 'expense' ELSE 'income' END,
   CASE o.role WHEN 'reversal' THEN -o.interest ELSE o.interest END,t.occurred_at
 FROM personal_operations o JOIN personal_agreements a ON a.id=o.agreement_id
 JOIN transactions t ON t.id=o.transaction_id WHERE o.interest>0;

-- Version is unique within an agreement. An undo precedes its replacement.
CREATE VIEW personal_running AS
 SELECT o.agreement_id,o.id,o.day,q.expected_version,
   sum(o.principal*(CASE WHEN (o.kind='advance')=(o.role='reversal') THEN -1 ELSE 1 END))
   OVER (PARTITION BY o.agreement_id ORDER BY o.day,q.expected_version,
     CASE o.role WHEN 'reversal' THEN 0 ELSE 1 END ROWS UNBOUNDED PRECEDING) AS balance
 FROM personal_operations o JOIN personal_requests q ON q.id=o.request_id;

CREATE VIEW personal_balances AS
 SELECT a.id,a.party_id,a.side,p.name,r.notes,r.due,r.archived,
   b.first_day,b.first_amount,b.corrected_day,b.opened,b.original,b.outstanding,b.interest_total,b.postings,
   (SELECT count(*) FROM personal_requests q WHERE q.agreement_id=a.id) AS version
 FROM personal_agreements a JOIN personal_parties p ON p.id=a.party_id
 JOIN personal_revisions r ON r.agreement_id=a.id AND r.version=(
   SELECT max(v.version) FROM personal_revisions v WHERE v.agreement_id=a.id)
 JOIN (SELECT agreement_id,
   max(CASE WHEN kind='advance' AND role='post' THEN day END) first_day,
   max(CASE WHEN kind='advance' AND role='post' THEN principal END) first_amount,
   max(CASE WHEN kind='advance' AND role='replacement' THEN day END) corrected_day,
   max(CASE WHEN kind='advance' AND role!='reversal' THEN day END) AS opened,
   sum(CASE WHEN kind='advance' THEN principal*(CASE WHEN role='reversal' THEN -1 ELSE 1 END) ELSE 0 END) AS original,
   sum(principal*(CASE WHEN (kind='advance')=(role='reversal') THEN -1 ELSE 1 END)) AS outstanding,
   sum(CASE WHEN role='reversal' THEN -interest ELSE interest END) AS interest_total,
   count(*) AS postings FROM personal_operations GROUP BY agreement_id) b ON b.agreement_id=a.id;

${immutable}

CREATE TRIGGER personal_request_validate BEFORE INSERT ON personal_requests BEGIN
 SELECT CASE
 WHEN NEW.action IN ('reverse','replace') AND NEW.day IS NOT date('now','localtime')
   THEN RAISE(ABORT,'Corrections must post on the local date today.')
 WHEN NEW.day>date('now','localtime') THEN RAISE(ABORT,'Future movements cannot be posted.')
 WHEN (SELECT count(*) FROM personal_requests WHERE agreement_id=NEW.agreement_id)<>NEW.expected_version
   THEN RAISE(ABORT,'Agreement changed. Refresh and review again.')
 WHEN NEW.action='open' AND NEW.due<NEW.day THEN RAISE(ABORT,'Due date precedes opening')
 WHEN NEW.action!='open' AND NOT EXISTS(SELECT 1 FROM personal_balances WHERE id=NEW.agreement_id
    AND archived=(NEW.action='restore') AND original>0)
   THEN RAISE(ABORT,'Agreement unavailable or archived')
 WHEN NEW.action='edit' AND NEW.due<(SELECT opened FROM personal_balances WHERE id=NEW.agreement_id)
   THEN RAISE(ABORT,'Due date precedes opening')
 WHEN NEW.action='archive' AND (SELECT outstanding FROM personal_balances WHERE id=NEW.agreement_id)<>0
   THEN RAISE(ABORT,'Only settled agreements may be archived')
 WHEN NEW.original_id IS NOT NULL AND NOT EXISTS(
   SELECT 1 FROM personal_operations o WHERE o.id=NEW.original_id AND o.agreement_id=NEW.agreement_id
     AND o.role!='reversal' AND o.day<=NEW.day
     AND NOT EXISTS(SELECT 1 FROM personal_operations x WHERE x.reverses=o.id))
   THEN RAISE(ABORT,'Invalid, future or already reversed operation')
 WHEN NEW.action='replace' AND EXISTS(SELECT 1 FROM personal_operations WHERE id=NEW.original_id AND kind='advance')
   AND NEW.day>(SELECT due FROM personal_balances WHERE id=NEW.agreement_id)
   THEN RAISE(ABORT,'Update the due date before replacing this advance.')
 WHEN EXISTS(SELECT 1 FROM personal_operations WHERE id=NEW.original_id AND kind='advance')
   AND (NEW.interest>0 OR EXISTS(SELECT 1 FROM personal_operations o WHERE o.agreement_id=NEW.agreement_id
     AND o.kind='payment' AND o.role!='reversal' AND NOT EXISTS(SELECT 1 FROM personal_operations x WHERE x.reverses=o.id)))
   THEN RAISE(ABORT,'Reverse dependent payments first. Advances cannot include interest.')
 END;
END;

CREATE TRIGGER personal_operation_validate BEFORE INSERT ON personal_operations BEGIN
 SELECT CASE
 WHEN NOT EXISTS(SELECT 1 FROM accounts WHERE id=NEW.account_id AND type IN ('bank','cash','wallet')
    AND currency='INR' AND archived_at IS NULL) THEN RAISE(ABORT,'Choose an active INR asset account')
 WHEN NOT EXISTS(SELECT 1 FROM personal_requests q LEFT JOIN personal_operations old ON old.id=q.original_id
   WHERE q.id=NEW.request_id AND q.agreement_id=NEW.agreement_id AND q.day=NEW.day
   AND NEW.kind=CASE q.action WHEN 'open' THEN 'advance' WHEN 'pay' THEN 'payment' ELSE old.kind END
   AND ((NEW.role='reversal' AND NEW.reverses=old.id AND NEW.principal=old.principal
       AND NEW.interest=old.interest AND NEW.account_id=old.account_id)
    OR (NEW.role=CASE WHEN q.action='replace' THEN 'replacement' ELSE 'post' END
       AND NEW.principal=q.principal AND NEW.interest=q.interest AND NEW.account_id=q.account_id)))
   THEN RAISE(ABORT,'Operation does not match its request')
 WHEN EXISTS(SELECT 1 FROM transactions WHERE id=NEW.transaction_id)
   THEN RAISE(ABORT,'Cannot link an existing transaction')
 WHEN NEW.kind='payment' AND NEW.role!='reversal' AND NOT EXISTS(
   SELECT 1 FROM personal_balances WHERE id=NEW.agreement_id AND NEW.day>=opened
     AND (outstanding>0 OR (NEW.role='replacement' AND NEW.principal=0)) AND outstanding>=NEW.principal AND interest_total<=9007199254740991-NEW.interest)
   THEN RAISE(ABORT,'Invalid date, settled agreement, overpayment or unsafe total')
 WHEN NEW.kind='payment' AND NEW.role='post' AND NEW.principal>0
   AND NEW.principal=(SELECT outstanding FROM personal_balances WHERE id=NEW.agreement_id)
   AND EXISTS(SELECT 1 FROM personal_operations o WHERE o.agreement_id=NEW.agreement_id
     AND o.kind='payment' AND o.role!='reversal' AND o.day>NEW.day
     AND NOT EXISTS(SELECT 1 FROM personal_operations x WHERE x.reverses=o.id))
   THEN RAISE(ABORT,'Settlement cannot precede a later payment.')
 END;
END;

CREATE TRIGGER personal_movement AFTER INSERT ON personal_operations BEGIN
 INSERT INTO transactions(id,account_id,type,amount_paise,description,occurred_at)
 SELECT transaction_id,account_id,
   CASE WHEN role!='reversal' THEN normal_type WHEN normal_type='income' THEN 'expense' ELSE 'income' END,
   principal+interest,label||' · '||name,day||'T12:00:00'
 FROM personal_postings WHERE id=NEW.id;
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'Missing account movement') END;
 INSERT INTO personal_late_interest(transaction_id,period_id,posted_day)
 SELECT NEW.transaction_id,p.id,date('now','localtime') FROM budget_periods p
 WHERE NEW.interest>0 AND p.status='closed' AND NEW.day BETWEEN p.period_start AND p.period_end
   AND EXISTS(SELECT 1 FROM personal_agreements WHERE id=NEW.agreement_id AND side='owe');
 SELECT CASE WHEN NEW.kind='payment' AND NEW.role!='reversal' AND NEW.principal>0
   AND EXISTS(SELECT 1 FROM personal_operations o WHERE o.agreement_id=NEW.agreement_id AND o.day>NEW.day)
   AND EXISTS(SELECT 1 FROM personal_running WHERE agreement_id=NEW.agreement_id AND balance<0)
   THEN RAISE(ABORT,'This payment would make historical principal negative. Choose a later date.') END;
END;

CREATE TRIGGER personal_execute AFTER INSERT ON personal_requests BEGIN
 INSERT INTO personal_parties SELECT NEW.id,NEW.party_name WHERE NEW.action='open' AND NEW.party_id=NEW.id;
 INSERT INTO personal_agreements SELECT NEW.id,NEW.party_id,NEW.side WHERE NEW.action='open';
 INSERT INTO personal_revisions
 SELECT NEW.id,NEW.agreement_id,NEW.expected_version+1,
    CASE WHEN NEW.action IN ('archive','restore') THEN b.due ELSE NEW.due END,
    CASE WHEN NEW.action IN ('archive','restore') THEN b.notes ELSE NEW.notes END,
    NEW.action='archive'
 FROM (SELECT 1) LEFT JOIN personal_balances b ON b.id=NEW.agreement_id
 WHERE NEW.action IN ('open','edit','archive','restore');

 INSERT INTO personal_operations
 SELECT NEW.id||':reversal',NEW.id,NEW.agreement_id,kind,'reversal',account_id,NEW.day,
   principal,interest,id,'personal:'||NEW.id||':reversal'
 FROM personal_operations WHERE id=NEW.original_id;
 INSERT INTO personal_operations
 SELECT NEW.id||':'||role,NEW.id,NEW.agreement_id,kind,role,NEW.account_id,NEW.day,
   NEW.principal,NEW.interest,NULL,'personal:'||NEW.id||':'||role
 FROM (SELECT CASE NEW.action WHEN 'open' THEN 'advance' WHEN 'pay' THEN 'payment'
    ELSE (SELECT kind FROM personal_operations WHERE id=NEW.original_id) END AS kind,
    CASE WHEN NEW.action='replace' THEN 'replacement' ELSE 'post' END AS role)
 WHERE NEW.action IN ('open','pay','replace');

 SELECT CASE WHEN NEW.action IN ('open','edit','archive','restore') AND
   NOT EXISTS(SELECT 1 FROM personal_revisions WHERE id=NEW.id)
   THEN RAISE(ABORT,'Missing agreement revision') END;
 SELECT CASE WHEN (SELECT count(*) FROM personal_operations WHERE request_id=NEW.id)<>
   CASE NEW.action WHEN 'replace' THEN 2 WHEN 'reverse' THEN 1 WHEN 'pay' THEN 1 WHEN 'open' THEN 1 ELSE 0 END
   THEN RAISE(ABORT,'Incomplete operation') END;
 SELECT CASE WHEN EXISTS(
   SELECT 1 FROM personal_operations o JOIN accounts a ON a.id=o.account_id WHERE o.request_id=NEW.id AND
    a.opening_balance_paise + coalesce((SELECT sum(CASE type WHEN 'income' THEN amount_paise ELSE -amount_paise END)
      FROM transactions WHERE account_id=a.id),0)
    + coalesce((SELECT sum(amount_paise) FROM account_transfers WHERE destination_account_id=a.id AND status='posted'),0)
    - coalesce((SELECT sum(amount_paise) FROM account_transfers WHERE source_account_id=a.id AND status='posted'),0)
    NOT BETWEEN -9007199254740991 AND 9007199254740991)
   OR EXISTS(SELECT 1 FROM personal_balances GROUP BY side HAVING sum(outstanding)>9007199254740991)
   THEN RAISE(ABORT,'Balance exceeds safe integer paise.') END;
END;
`;

// Protect both sides of the relationship, including INSERT OR REPLACE.
const guards = `
CREATE TRIGGER personal_late_guard BEFORE INSERT ON personal_late_interest
 WHEN NOT EXISTS(SELECT 1 FROM personal_postings o JOIN budget_periods p ON p.id=NEW.period_id
   WHERE o.transaction_id=NEW.transaction_id AND o.side='owe' AND o.interest>0 AND p.status='closed'
    AND o.day BETWEEN p.period_start AND p.period_end AND NEW.posted_day=date('now','localtime'))
 OR EXISTS(SELECT 1 FROM personal_late_interest WHERE transaction_id=NEW.transaction_id AND period_id=NEW.period_id)
 BEGIN SELECT RAISE(ABORT,'Invalid late interest attribution'); END;
CREATE TRIGGER personal_late_update BEFORE UPDATE ON personal_late_interest
 BEGIN SELECT RAISE(ABORT,'Immutable budget attribution'); END;
CREATE TRIGGER personal_late_delete BEFORE DELETE ON personal_late_interest
 BEGIN SELECT RAISE(ABORT,'Immutable budget attribution'); END;
CREATE TRIGGER personal_reserved_id BEFORE INSERT ON transactions
 WHEN NEW.id GLOB 'personal:*' AND NOT EXISTS(SELECT 1 FROM personal_operations WHERE transaction_id=NEW.id)
 BEGIN SELECT RAISE(ABORT,'Missing personal operation'); END;
CREATE TRIGGER personal_reserved_change BEFORE UPDATE OF id ON transactions
 WHEN NEW.id<>OLD.id AND NEW.id GLOB 'personal:*'
 BEGIN SELECT RAISE(ABORT,'Reserved personal identifier'); END;
CREATE TRIGGER personal_revision_guard BEFORE INSERT ON personal_revisions WHEN NOT EXISTS(
 SELECT 1 FROM personal_requests q WHERE q.id=NEW.id AND q.agreement_id=NEW.agreement_id
 AND q.action IN ('open','edit','archive','restore') AND NEW.version=q.expected_version+1)
 BEGIN SELECT RAISE(ABORT,'Invalid revision'); END;
CREATE TRIGGER personal_party_guard BEFORE INSERT ON personal_parties WHEN NOT EXISTS(
 SELECT 1 FROM personal_requests WHERE id=NEW.id AND party_id=id AND action='open')
 BEGIN SELECT RAISE(ABORT,'Invalid party'); END;
CREATE TRIGGER personal_agreement_guard BEFORE INSERT ON personal_agreements WHEN NOT EXISTS(
 SELECT 1 FROM personal_requests WHERE id=NEW.id AND party_id=NEW.party_id AND action='open' AND side=NEW.side)
 BEGIN SELECT RAISE(ABORT,'Invalid agreement'); END;
CREATE TRIGGER personal_asset_type BEFORE UPDATE OF type,currency ON accounts
 WHEN (NEW.type='credit' OR NEW.currency!='INR') AND EXISTS(SELECT 1 FROM personal_operations WHERE account_id=OLD.id)
 BEGIN SELECT RAISE(ABORT,'Account has personal history'); END;
CREATE TRIGGER personal_asset_replace BEFORE INSERT ON accounts
 WHEN EXISTS(SELECT 1 FROM personal_operations WHERE account_id=NEW.id)
 BEGIN SELECT RAISE(ABORT,'Account has personal history'); END;
${['INSERT','UPDATE','DELETE'].map(action => `
 CREATE TRIGGER personal_protect_${action} BEFORE ${action} ON transactions
 WHEN ${action === 'INSERT' ? 'EXISTS(SELECT 1 FROM transactions WHERE id=NEW.id) AND ' : ''}
 EXISTS(SELECT 1 FROM personal_operations WHERE transaction_id=${action === 'INSERT' ? 'NEW' : 'OLD'}.id
 ${action === 'UPDATE' ? 'OR transaction_id=NEW.id' : ''})
 BEGIN SELECT RAISE(ABORT,'Use a personal reversal or correction'); END;
`).join('')}
${['commitment_payments','savings_contributions'].map(table => ['INSERT','UPDATE'].map(action => `
 CREATE TRIGGER personal_exclude_${table}_${action} BEFORE ${action} ON ${table}
 WHEN EXISTS(SELECT 1 FROM personal_operations WHERE transaction_id=NEW.transaction_id)
 BEGIN SELECT RAISE(ABORT,'Personal movement already linked'); END;
`).join('')).join('')}
`;

export const previewName = 'finasta-debt-v7-hardened-preview.db';

// Production activation needs a separately approved backup and restore rehearsal.
// In-memory test adapters have no Expo path. All Expo files are allowlisted.
export function requirePreview(db: SQLiteDatabase) {
  const file = db.databasePath?.split(/[\\/]/).pop();
  if (file !== undefined && file !== ':memory:' && file !== previewName) {
    throw new Error('Migration disabled outside the isolated preview. A verified backup and restore are required.');
  }
}

export const personalVersion = 7;
const name = 'personal_debts_receivables_ledger';

export async function checkKeys(db: SQLiteDatabase) {
  const row = await db.getFirstAsync<{ foreign_keys: number }>('PRAGMA foreign_keys');
  if (row?.foreign_keys !== 1) throw new Error('Foreign keys required for personal postings.');
}

export async function diagnose(db: SQLiteDatabase) {
  try {
    await checkKeys(db);
    await checkLegacy(db, 7);
    await inspectLedger(db, schema + guards);
    return { ok: true as const };
  } catch (error) {
    setState(db, 'failed');
    return { ok: false as const, issue: error instanceof Error ? error.message : String(error) };
  }
}

export async function migratePersonal(db: SQLiteDatabase) {
  requirePreview(db);
  install(db);
  setState(db, 'starting');
  try {
    await checkKeys(db);
    await db.withTransactionAsync(async () => {
      const last = await db.getFirstAsync<{version:number}>('SELECT max(version) version FROM schema_migrations');
      if (last?.version !== 7) {
        await checkLegacy(db, 6);
        await db.execAsync(schema);
        await db.execAsync(guards);
        await db.runAsync('INSERT INTO schema_migrations(version,name) VALUES (?,?)', personalVersion, name);
      }
      const result = await diagnose(db);
      if (!result.ok) throw new Error(result.issue);
    });
    await verifyBacking(db);
    setState(db, 7);
  } catch (error) {
    setState(db, 'failed');
    throw error;
  }
}
