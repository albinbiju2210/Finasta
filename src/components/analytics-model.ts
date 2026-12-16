import { reportSource, signedTotal } from '../core/report-source';
import { totals } from '../core/personal';
import type { SQLiteDatabase } from 'expo-sqlite';
import { getAccountBalances, getAvailableBalancePaise } from '../core/account-balances';
import { getBudgetPeriodSummary, listBudgetPeriods } from '../core/budget-workflows';
import { EXPENSE_AMOUNT_SQL, addReportPaise as add, financeGroups, type FinanceGroup } from '../core/financial-analytics';
import { getIncomeTargetProgress, planForecast } from '../core/income-reporting';
import { listSavingsGoals } from '../core/savings-goals';
import { catalog, usage } from './budget-model';
import { dashboard } from './commitment-model';
import { savingsSummary } from './savings-model';
import { localDay, validDay } from './transaction-model';

export const presets = ['This month', 'Previous month', 'Last three months', 'Last six months',
  'This year', 'Previous year', 'All history', 'Custom range'] as const;
export type Span = { from: string; to: string };
export type Filter = Span & { label: typeof presets[number] };
const day = 86400000;
const time = (s: string) => Date.parse(s + 'T00:00:00Z');
const shift = (s: string, n: number) => new Date(time(s) + n * day).toISOString().slice(0, 10);
function month(s: string, offset: number) {
  const date = new Date(time(s));
  date.setUTCMonth(date.getUTCMonth() + offset, 1);
  return date.toISOString().slice(0, 10);
}

export function ranges(filter: Filter, today: string, first = today, last = today) {
  const year = today.slice(0, 4) + '-01-01';
  const start = month(today, 0);
  function period(from: string, to: string, months: number, partial = false) {
    const prior = month(from, -months);
    const end = shift(from, -1);
    const matching = month(to, -months).slice(0, 8) + to.slice(8);
    // Clamp e.g. March 31 to the last day of February.
    const cutoff = validDay(matching) ? matching : shift(month(matching.slice(0, 8) + '01', 1), -1);
    return { from, to, previous: { from: prior, to: partial ? cutoff : end } };
  }
  switch (filter.label) {
    case 'This month': return period(start, today, 1, true);
    case 'Previous month': return period(month(start, -1), shift(start, -1), 1);
    case 'Last three months': return period(month(start, -2), today, 3, true);
    case 'Last six months': return period(month(start, -5), today, 6, true);
    case 'This year': return period(year, today, 12, true);
    case 'Previous year': return period(month(year, -12), shift(year, -1), 12);
    case 'All history': return { from: first < today ? first : today, to: last > today ? last : today, previous: null };
    case 'Custom range': {
      const { from, to } = filter;
      if (!validDay(from) || !validDay(to) || from > to || from < '0100-01-01') throw new Error('Invalid dates');
      const duration = (time(to) - time(from)) / day + 1;
      return { from, to, previous: time(from) - duration * day < time('0100-01-01') ? null :
        { from: shift(from, -duration), to: shift(from, -1) } };
    }
  }
}

export const share = (value: number, total: number) => total > 0 ? value / total : 0;
export function progressWidth(value: number, total: number) {
  return Math.max(0, Math.min(1, share(value,total))) * 100;
}
export function percent(value: number, total: number) {
  const n = share(value, total) * 100;
  return !total ? '—' : n > 0 && n < 0.1 ? '<0.1%' : n < 100 && n > 99.95 ? '>99.9%' : Number(n.toFixed(1)) + '%';
}
type Flow = { income: number; expense: number; net: number };
const empty = (): Flow => ({ income: 0, expense: 0, net: 0 });
type Category = { key: string | null; name: string; amount: number; count: number };
function summarize(rows: FinanceGroup[]) {
  const total = empty();
  const accounts = new Map<string, Flow>();
  const series = new Map<string, Flow>();
  const byAccount = new Map<string, Map<string, Flow>>();
  const groups = { income: new Map<string | null, Category>(), expense: new Map<string | null, Category>() };
  for (const { account, bucket, name, category, kind, amount, entries } of rows) {
    const timeline = byAccount.get(account) ?? new Map<string, Flow>();
    byAccount.set(account, timeline);
    const owner = accounts.get(account) ?? empty();
    const point = series.get(bucket) ?? empty();
    const activity = timeline.get(bucket) ?? empty();
    for (const f of [total, owner, point, activity]) {
      f[kind] = signedTotal(f[kind], amount);
      f.net = signedTotal(f.income, -f.expense);
    }
    accounts.set(account, owner);
    series.set(bucket, point);
    timeline.set(bucket, activity);
    const item = groups[kind].get(category) ?? { key: category, name: name ?? 'Uncategorized ' + kind, amount: 0, count: 0 };
    item.amount = signedTotal(item.amount, amount);
    item.count += entries;
    groups[kind].set(category, item);
  }
  return { total, accounts, series, byAccount, groups };
}

export function timeline(span: Span, daily: boolean, series?: Map<string, Flow>) {
  const points = [];
  const end = span.to.slice(0, daily ? 10 : 7);
  for (let key = span.from.slice(0, end.length); key <= end;) {
    points.push({ key, ...(series?.get(key) ?? empty()) });
    if (key === end) break;
    key = daily ? shift(key, 1) : month(key + '-01', 1).slice(0, 7);
  }
  return points.reverse();
}

export async function cashReport(db: SQLiteDatabase, filter: Filter, today = localDay()) {
  const bounds = filter.label === 'All history' ? await db.getFirstAsync<{ first: string; last: string }>(
    `SELECT MIN(substr(t.occurred_at,1,10)) AS first, MAX(substr(t.occurred_at,1,10)) AS last
     FROM ${await reportSource(db)} t JOIN accounts a ON t.account_id=a.id
     WHERE (t.type='income' AND a.type!='credit') OR (t.type='expense' AND (${EXPENSE_AMOUNT_SQL})<>0)`) : null;
  const span = ranges(filter, today, bounds?.first ?? today, bounds?.last ?? today);
  const { from, to, previous } = span;
  const daily = time(to) - time(from) < 45 * day;
  const current = summarize(await financeGroups(db, from, to, daily));
  const prior = previous ? summarize(await financeGroups(db, previous.from, previous.to, false)) : null;
  const plans = await planForecast(db, from, to);
  const priorPlans = previous ? await planForecast(db, previous.from, previous.to) : null;
  const targets = await getIncomeTargetProgress(db, to);
  const priorTargets = previous ? await getIncomeTargetProgress(db, previous.to) : [];
  return { span, daily, current, prior, plans, priorPlans, targets, priorTargets };
}
export type Report = Awaited<ReturnType<typeof cashReport>>;

export async function budgetReport(db: SQLiteDatabase, id: string, period?: string) {
  const periods = await listBudgetPeriods(db, id);
  const index = period ? periods.findIndex(p => p.id === period) : 0;
  async function read(i: number) {
    if (!periods[i]) return null;
    const s = await getBudgetPeriodSummary(db, periods[i].id);
    if (!s) return null;
    return { ...s, ...usage(s.overallLimitPaise, s.overallRolloverInPaise, s.overallSpentPaise) };
  }
  return { periods, selected: await read(index), previous: await read(index + 1) };
}

export async function snapshot(db: SQLiteDatabase, today = localDay()) {
  const accounts = await getAccountBalances(db);
  const balance = getAvailableBalancePaise(accounts);
  const positive = getAvailableBalancePaise(accounts.filter(a => a.current_balance_paise !== null && a.current_balance_paise > 0));
  const goals = await listSavingsGoals(db);
  const savings = savingsSummary(goals);
  const commitments = await dashboard(db, today);
  const paid = await db.getFirstAsync<{ principal: number }>(`
    SELECT COALESCE(SUM(amount),0) AS principal FROM (
      SELECT p.principal_paid_paise AS amount FROM commitment_payments p
      JOIN financial_commitments f ON f.id=p.commitment_id WHERE f.commitment_type='emi'
      UNION ALL
      SELECT a.principal_paid_paise FROM commitment_payment_allocations a
      JOIN commitment_payments p ON p.id=a.payment_id
      JOIN financial_commitments f ON f.id=p.commitment_id WHERE f.commitment_type='emi'
    )`);
  const principal = add(0, paid?.principal ?? 0);
  const repayments = commitments.rows.filter(r => r.commitment_type === 'emi').reduce((n, r) => add(n, r.paid), 0);
  const budgets = await catalog(db);
  const budget = budgets[0] ? await budgetReport(db, budgets[0].id) : null;
  return { personal: await totals(db), accounts, balance, positive, goals, savings, commitments, principal, repayments, budgets, budget };
}
export type Snapshot = Awaited<ReturnType<typeof snapshot>>;

export function csv(report: Report, detail: boolean) {
  const { span, current } = report;
  const rows: (number | string)[][] = detail
    ? [['From', 'To', 'Recorded type', 'Category', 'Entries', 'Amount (paise)']]
    : [['From', 'To', 'Period', 'Recorded income (paise)', 'Expenses (paise)', 'Net (paise)']];
  if (detail) {
    for (const kind of ['income', 'expense'] as const) {
      for (const item of current.groups[kind].values()) rows.push([span.from, span.to, kind, item.name, item.count, item.amount]);
    }
  } else {
    const total = current.total;
    rows.push([span.from, span.to, 'Total', total.income, total.expense, total.net]);
    for (const p of timeline(span, report.daily, current.series)) rows.push([span.from, span.to, p.key, p.income, p.expense, p.net]);
  }
  function cell(value: string | number) {
    if (typeof value === 'number') return String(value);
    const safe = /^[\s\uFEFF]*[=+@-]/.test(value) ? "'" + value : value;
    return '"' + safe.replace(/"/g, '""') + '"';
  }
  return '\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n') + '\r\n';
}
