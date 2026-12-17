import type { SQLiteDatabase } from 'expo-sqlite';
import { verifyPostedBalances } from './account-balances';
import { transaction } from './database/ownership';
import { checkKeys } from './database/personal';
import { personalEnabled, reportSource } from './report-source';

export type Side = 'owe' | 'lent';
export type Agreement = {
  id: string; party_id: string; name: string; side: Side; notes: string; due: string | null;
  first_day: string; first_amount: number; corrected_day: string | null;
  original: number; outstanding: number; opened: string; interest_total: number; archived: number;
  version: number; postings: number;
};
export type Movement = {
  id: string; agreement_id: string; account_id: string; account: string; label: string; name: string;
  kind: 'advance' | 'payment'; day: string; principal: number; interest: number;
  role: 'post' | 'reversal' | 'replacement'; reversed: number; reason: string; reverses: string | null;
  request_id: string; notes: string; created_at: string; original_day: string | null;
};
type Amounts = { account: string; principal: number; interest: number };
type Existing = { agreement: string; version: number };
export type Command = { key: string; date: string; notes?: string } & (
  | ({ action: 'open'; side: Side; name: string; party?: string; due?: string } & Amounts)
  | (Existing & ({ action: 'pay' } & Amounts
    | { action: 'reverse'; original: string; reason: string }
    | { action: 'replace'; original: string; reason: string } & Amounts
    | { action: 'edit'; due?: string } | { action: 'archive' | 'restore' }))
);

export function todayLocal(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth()+1).padStart(2,'0'), String(date.getDate()).padStart(2,'0')].join('-');
}

function day(s: string) {
  const d = new Date(s + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !Number.isFinite(+d) || d.toISOString().slice(0,10) !== s) {
    throw new Error('Use a valid date in YYYY-MM-DD format.');
  }
  return s;
}

export function paise(raw: string) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(raw.trim());
  if (!match) throw new Error('Enter a nonnegative amount with up to two decimal places.');
  const value = Number(match[1] + (match[2] ?? '').padEnd(2,'0'));
  if (!Number.isSafeInteger(value)) throw new Error('Amount too large.');
  return value;
}

export function gross(principal: number, interest: number) {
  if (![principal,interest,principal+interest].every(v => Number.isSafeInteger(v) && v >= 0) ||
      principal+interest === 0) throw new Error('Enter a positive total in whole paise.');
  return principal + interest;
}

export function prepareCommand(c: Command) {
  const opening = c.action === 'open';
  const correction = c.action === 'reverse' || c.action === 'replace';
  const due = 'due' in c && c.due ? day(c.due) : null;
  const date = day(c.date);
  if (!c.key.trim()) throw new Error('Missing request key.');
  if (date > todayLocal()) throw new Error('Future movements cannot be posted.');
  if (correction && !c.reason.trim()) throw new Error('Give a correction reason.');
  if (opening && !c.party && !c.name.trim()) throw new Error('Enter a person’s name.');
  if (opening && due && due < date) throw new Error('Due date precedes the opening date.');
  if ('account' in c) {
    if (!c.account) throw new Error('Select an account.');
    gross(c.principal,c.interest);
    if (opening && c.interest) throw new Error('Opening amount must be principal.');
  }
  return {
    id: c.key, action: c.action, agreement_id: opening ? c.key : c.agreement,
    party_id: opening ? c.party ?? c.key : null, party_name: opening && !c.party ? c.name.trim() : null,
    side: opening ? c.side : null, account_id: 'account' in c ? c.account : null,
    original_id: correction ? c.original : null, day: date, due, notes: c.notes?.trim() ?? '',
    reason: correction ? c.reason.trim() : '', principal: 'principal' in c ? c.principal : 0,
    interest: 'interest' in c ? c.interest : 0, expected_version: opening ? 0 : c.version,
  };
}

export async function post(db: SQLiteDatabase, c: Command) {
  const row = prepareCommand(c);
  const keys = Object.keys(row) as (keyof typeof row)[];
  if (!personalEnabled(db)) throw new Error("Personal ledger is not initialized.");
  return transaction(db, async db => {
    await checkKeys(db);
    await reportSource(db);
    const replay = async () => {
      const existing = await db.getFirstAsync<typeof row>('SELECT * FROM personal_requests WHERE id=?', row.id);
      if (!existing) return false;
      if (keys.some(key => row[key] !== existing[key])) throw new Error('Request key already used for different data.');
      return true;
    };
    if (!await replay()) {
      if ((row.action === 'reverse' || row.action === 'replace') && row.day !== todayLocal()) {
        throw new Error('Corrections must post on today’s date.');
      }
      try {
        await db.runAsync(`INSERT INTO personal_requests(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})`,
          ...Object.values(row));
      } catch (cause) {
        if (!await replay()) throw cause;
      }
    }
    await verifyPostedBalances(db);
    return row.agreement_id;
  });
}

export function state(a: Agreement, today = todayLocal()) {
  return !a.original ? 'Voided' : a.archived ? 'Archived' : !a.outstanding ? 'Settled'
    : a.due && a.due < today ? 'Overdue' : a.outstanding < a.original ? 'Partial' : 'Active';
}

export async function totals(db: SQLiteDatabase) {
  if (await reportSource(db) === 'transactions') return null;
  const result = await db.getFirstAsync<{ owe: number; lent: number }>(`
    SELECT coalesce(sum(CASE WHEN side='owe' THEN outstanding ELSE 0 END),0) owe,
      coalesce(sum(CASE WHEN side='lent' THEN outstanding ELSE 0 END),0) lent FROM personal_balances`);
  if (!result || !Object.values(result).every(Number.isSafeInteger)) throw new Error('Unsafe personal balance.');
  return result;
}

export async function history(db: SQLiteDatabase, id: string | null, offset = 0, limit = 10) {
  await reportSource(db);
  return db.getAllAsync<Movement>(`
    SELECT o.*, a.name account,q.reason,q.notes AS notes,q.created_at,old.day AS original_day,
      EXISTS(SELECT 1 FROM personal_operations x WHERE x.reverses=o.id) reversed
    FROM personal_requests q JOIN personal_postings o ON q.id=o.request_id
    JOIN accounts a ON a.id=o.account_id
    LEFT JOIN personal_operations old ON old.id=q.original_id
    ${id ? 'WHERE o.agreement_id=?' : `WHERE o.request_id IN (
      SELECT id FROM personal_requests INDEXED BY personal_recent
      WHERE action IN ('open','pay','reverse','replace') ORDER BY day DESC,seq DESC LIMIT ?)`}
    ORDER BY ${id ? 'o.day' : 'q.day'} DESC,q.seq DESC,o.role ASC LIMIT ? OFFSET ?`, ...(id ? [id] : [limit + offset]), limit, offset);
}

export async function overview(db: SQLiteDatabase) {
  await reportSource(db);
  const rows = await db.getAllAsync<Agreement>('SELECT * FROM personal_balances ORDER BY due IS NULL,due,name,id');
  const accounts = await db.getAllAsync<{id: string; name: string}>(
    "SELECT id,name FROM accounts WHERE archived_at IS NULL AND type!='credit' AND currency='INR' ORDER BY name");
  const recent = await history(db,null,0,4);
  const today = todayLocal();
  const end = new Date(today+'T00:00:00Z');
  end.setUTCDate(end.getUTCDate()+30);
  const through = end.toISOString().slice(0,10);
  const parties = Array.from(new Map(rows.map(a => [a.party_id,a])).values());
  function summary(side: Side) {
    const list = rows.filter(a => a.side === side);
    const people = new Map<string,number>();
    let total = 0, overdue = 0;
    for (const a of list) {
      total += a.outstanding;
      if (state(a,today) === 'Overdue') overdue += a.outstanding;
      people.set(a.party_id,(people.get(a.party_id) ?? 0)+a.outstanding);
    }
    if (!Number.isSafeInteger(total)) throw new Error('Unsafe personal balance.');
    const upcoming = list.filter(a => a.outstanding && a.due && a.due >= today && a.due <= through);
    return { list, people, total, overdue, upcoming };
  }
  return { parties, accounts, recent, today, owe: summary('owe'), lent: summary('lent') };
}
export type Dashboard = Awaited<ReturnType<typeof overview>>;

export function review(c: Command, agreement?: Agreement, original?: Movement) {
  const row = prepareCommand(c);
  const opening = c.action === 'open' || original?.kind === 'advance';
  if (row.due && agreement && row.due < agreement.opened) throw new Error('Due date precedes opening.');
  if (agreement && row.day < agreement.opened) throw new Error('Payment precedes opening.');
  if (opening && row.interest) throw new Error('Advances cannot include interest.');
  const base = (agreement?.outstanding ?? 0) + (original?.principal ?? 0);
  const remaining = opening ? row.principal : base - row.principal;
  if (remaining < 0) throw new Error('Principal exceeds the outstanding amount.');
  const owe = (agreement?.side ?? row.side) === 'owe';
  const sign = opening === owe ? 1 : -1;
  const oldGross = original ? gross(original.principal,original.interest) : 0;
  return { remaining, movement: sign*(row.principal+row.interest), undo: -sign*oldGross,
    contribution: row.interest-(original?.interest ?? 0), metric: owe ? 'Expense' : 'Income' };
}
