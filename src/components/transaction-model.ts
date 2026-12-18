import { preferredAccount } from '../core/preferences';
import { checkEntry, logChange } from '../core/journal';
import { verifyPostedBalances } from '../core/account-balances';
import { requireOpenSpending } from '../core/closed-spending';
import { transaction } from '../core/database/ownership';
import { personalEnabled, reportSource, movementFields, movementJoin } from '../core/report-source';
import type { SQLiteDatabase } from 'expo-sqlite';
import { getActiveAccounts } from '../core/account-management';
import { EXPENSE_AMOUNT_SQL } from '../core/financial-analytics';
import { parseRupeesToPaise } from '../core/money';
import { createTransaction, updateTransaction } from '../core/transaction-service';

export type Kind = 'income' | 'expense';
export type Category = { id: string; name: string; type: Kind };
export type Entry = { payment_method?:string; notes?:string; revision?:string|null;
  card_kind?:string; cash_delta?:number;
  personal_label?: string; principal?: number; interest?: number; interest_type?: 'income' | 'expense';
  agreement_id?: string; adjustment?: number;
  id: string; type: Kind; description: string; amount_paise: number; occurred_at: string;
  category_id: string | null; category_name: string | null;
  account_id: string; account_name: string; archived_at: string | null;
  payment_count: number; commitment_name: string | null; reported_paise: number;
};
export type Filters = {
  type: Kind | ''; account: string; category: string | null; start: string; end: string;
};
export const all: Filters = { type: '', account: '', category: '', start: '', end: '' };

export function localDay(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

export function validDay(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(day + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

export function period(previous = false, today = new Date()) {
  const year = today.getFullYear();
  const month = today.getMonth();
  return {
    start: localDay(new Date(year, previous ? month - 1 : month, 1)),
    end: previous ? localDay(new Date(year, month, 0)) : localDay(today),
  };
}

// Keep the original movement visible even when only part of it enters reports.
export async function loadActivity(db: SQLiteDatabase, selection?: {ordinaryId:string}) {
  await reportSource(db);
  const [accounts, categories, entries] = await Promise.all([
    getActiveAccounts(db),
    db.getAllAsync<Category>('SELECT id, name, type FROM categories ORDER BY name'),
    db.getAllAsync<Entry>(`
      SELECT ${personalEnabled(db) ? "t.payment_method, j.id revision,json_extract(j.new_values_json,'$.notes') notes,(SELECT kind FROM card_events WHERE purchase=t.id) card_kind," : ''} ${movementFields(db)} t.id, t.account_id, t.category_id, t.type, t.amount_paise, t.description, t.occurred_at,
        c.name AS category_name, a.name AS account_name, a.archived_at,
        (SELECT COUNT(*) FROM commitment_payments p WHERE p.transaction_id = t.id) AS payment_count,
        (SELECT f.name FROM commitment_payments p JOIN financial_commitments f ON f.id = p.commitment_id
          WHERE p.transaction_id = t.id LIMIT 1) AS commitment_name,
        CASE WHEN t.type = 'expense' THEN ${EXPENSE_AMOUNT_SQL}
             WHEN a.type = 'credit' THEN 0 ELSE t.amount_paise END AS reported_paise
      FROM transactions t ${movementJoin(db)} JOIN accounts a ON a.id = t.account_id
      ${personalEnabled(db)?"LEFT JOIN change_logs j ON j.rowid=(SELECT rowid FROM change_logs WHERE entity_type='entry' AND entity_id=t.id ORDER BY rowid DESC LIMIT 1)":""}
      LEFT JOIN categories c ON c.id = t.category_id
      ${selection ? 'WHERE t.id = ?' : 'ORDER BY t.occurred_at DESC, t.created_at DESC, t.id DESC'}`,
      ...(selection ? [selection.ordinaryId] : [])),
  ]);
  if(!selection && personalEnabled(db)) {
    const events=await db.getAllAsync<Entry>(`
      SELECT 'card:'||e.id id, e.kind card_kind,e.cash_delta,e.card account_id,
        e.category_id, c.name category_name, a.name account_name,a.archived_at,
        e.description, e.day occurred_at, e.amount amount_paise,e.spending reported_paise,
        CASE WHEN e.spending<0 OR e.cash_delta>0 THEN 'income' ELSE 'expense' END type,
        0 payment_count, NULL commitment_name
      FROM card_effects e JOIN accounts a ON a.id=e.card LEFT JOIN categories c ON c.id=e.category_id
      WHERE e.cash_delta<>0 OR e.spending<>0 ORDER BY e.day DESC,e.seq DESC`);
    if (events.length) {
      for (const event of events) entries.push(event);
      entries.sort((a,b)=>b.occurred_at.localeCompare(a.occurred_at));
    }
  }
  for (const row of entries) {
    if (row.personal_label) row.reported_paise = row.adjustment!;
  }
  const historical = new Map(accounts.map(a => [a.id, a.name]));
  for (const row of entries) {
    if (row.archived_at) historical.set(row.account_id, row.account_name + ' · archived');
  }
  return { preferred:personalEnabled(db)?await preferredAccount(db):'',accounts, categories, entries, historical: Array.from(historical, ([id, name]) => ({ id, name })) };
}
export type Activity = Awaited<ReturnType<typeof loadActivity>>;

export function activityView(entries: Entry[], filters: Filters, search: string) {
  const query = search.trim().toLowerCase();
  const days = new Map<string, Entry[]>();
  let income = 0, expenses = 0, count = 0, invalid = false;
  for (const row of entries) {
    const kind = row.card_kind ? (row.cash_delta ? null : 'expense') : row.personal_label ? (row.interest ? row.interest_type : null) : row.type;
    const date = row.occurred_at.slice(0, 10);
    if ((filters.start && date < filters.start) || (filters.end && date > filters.end) ||
        (filters.type && kind !== filters.type) ||
        (filters.account && row.account_id !== filters.account) ||
        (filters.category !== '' && row.category_id !== filters.category) ||
        (query && !(row.notes || row.payment_method
          ? [row.description,row.notes,row.payment_method].join(' ')
          : row.description ?? '').toLowerCase().includes(query))) continue;
    const group = days.get(date);
    if (group) group.push(row);
    else days.set(date,[row]);
    count++;
    if (row.payment_count > 1 || !Number.isSafeInteger(row.reported_paise) || (!row.personal_label && !row.card_kind && row.reported_paise < 0)) invalid = true;
    if (kind === 'income') income += row.reported_paise;
    else expenses += row.reported_paise;
    if (!Number.isSafeInteger(income) || !Number.isSafeInteger(expenses)) invalid = true;
  }
  const totals = invalid || !Number.isSafeInteger(income) || !Number.isSafeInteger(expenses) || !Number.isSafeInteger(income - expenses)
    ? null : { income, expenses, net: income - expenses };
  return { count, totals, sections: Array.from(days, ([title, data]) => ({ title, data })) };
}

export function amountInput(paise: number) {
  const digits = String(paise).padStart(3, '0');
  return digits.slice(0, -2) + '.' + digits.slice(-2);
}

export function parseAmount(value: string) {
  const input = value.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(input)) return null;
  const paise = parseRupeesToPaise(input);
  if (paise === null || paise <= 0) return null;
  return paise;
}

type Draft = { notes?:string; paymentMethod?:string; reason?:string; type: Kind; amount: string; account: string; category: string; date: string; description: string };

export function validate(draft: Draft, data: Activity, entry?: Entry) {
  const amountPaise = parseAmount(draft.amount);
  if (amountPaise === null) return 'Enter a positive INR amount with up to two decimal places.';
  if (entry?.payment_count && (entry.amount_paise !== amountPaise || entry.type !== draft.type)) {
    return 'The payment controls its amount and type.';
  }
  if (!validDay(draft.date)) return 'Enter a valid date in YYYY-MM-DD format.';
  if (!draft.account || (draft.account !== entry?.account_id && !data.accounts.some(a => a.id === draft.account))) {
    return 'Choose an active account.';
  }
  if(!entry && draft.type==='income' && data.accounts.some(a=>a.id===draft.account && a.type==='credit'))
    return 'Use Accounts to record a card payment or refund. Select a liquid account for income.';
  const category = data.categories.find(c => c.id === draft.category && c.type === draft.type);
  if (!category) return 'Choose a matching category.';
  return {
    ...(draft.notes===undefined?{}:{notes:draft.notes,paymentMethod:draft.paymentMethod,reason:draft.reason,revision:entry?.revision}),
    accountId: draft.account, categoryId: category.id, amountPaise, type: draft.type,
    description: draft.description.trim() || category.name,
    occurredAt: entry && draft.date === entry.occurred_at.slice(0, 10)
      ? entry.occurred_at : draft.date + 'T12:00:00',
  };
}

// v6 has a shared update service. Insert and delete retain the screen's existing SQL.
export async function saveEntry(db: SQLiteDatabase, input: Exclude<ReturnType<typeof validate>, string>, entry?: Entry) {
  if (entry?.card_kind) throw new Error('Use a card reversal.');
  if (entry?.personal_label) throw new Error('Use a personal correction.');
  if (entry) return updateTransaction(db, { transactionId: entry.id, ...input });
  return createTransaction(db, input);
}

export async function removeEntry(db: SQLiteDatabase, entry: Entry,expected?:string|null) {
  if (entry.card_kind) throw new Error('Use a card reversal.');
  if (entry.personal_label) throw new Error('Use a personal reversal.');
  if (entry.payment_count) throw new Error('Linked payment cannot be deleted.');
  await transaction(db, async tx => {
    await requireOpenSpending(tx, undefined, entry.id);
    if(personalEnabled(tx)){
      const old=await checkEntry(tx,entry.id,expected);
      if(await tx.getFirstAsync('SELECT id FROM commitment_payments WHERE transaction_id=?',entry.id)) throw Error('Use Commitments.');
      await logChange(tx,'entry',entry.id,old,null,'Reversed from Activity');
    }
    const result = await tx.runAsync('DELETE FROM transactions WHERE id = ?', entry.id);
    if (result.changes !== 1) throw new Error('Transaction no longer exists.');
    await verifyPostedBalances(tx);
  });
}
