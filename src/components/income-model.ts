import { completed,periods as forecastPeriods } from '../core/plan-revisions';
import type { SQLiteDatabase } from 'expo-sqlite';
import { archived, listIncomePlans, type IncomePlan, type IncomePlanInput } from '../core/income-plans';
import { getIncomeReport, getIncomeTargetProgress, occurrenceDates } from '../core/income-reporting';
import { amountInput, localDay, parseAmount, validDay } from './transaction-model';

export const sources = ['salary', 'allowance', 'delivery', 'freelance', 'business', 'investment', 'other'] as const;
export const cycles = ['One time', 'daily', 'weekly', 'monthly', 'yearly', 'irregular'] as const;
export const periods = ['daily', 'weekly', 'monthly', 'yearly', 'custom'] as const;
export type Draft = {
  name: string; description: string; source: typeof sources[number]; amount: string;
  cycle: typeof cycles[number]; start: string; end: string;
};

export function frequency(p: IncomePlan) {
  return p.frequency === 'daily' && p.start_date === p.end_date ? 'One time' : p.frequency;
}

export function draft(p?: IncomePlan): Draft {
  return { name: p?.name ?? '', description: p?.description ?? '', source: p?.income_type ?? 'salary',
    amount: p ? amountInput(p.expected_amount_paise) : '', cycle: p ? frequency(p) : 'monthly',
    start: p?.start_date ?? localDay(), end: p && frequency(p) !== 'One time' ? p.end_date ?? '' : '' };
}

export function prepare(value: Draft): IncomePlanInput {
  const name = value.name.trim();
  if (!name) throw new Error('Enter a name.');
  const expectedAmountPaise = parseAmount(value.amount);
  if (expectedAmountPaise === null) throw new Error('Enter a positive INR amount with up to two decimals.');
  const startDate = value.start.trim();
  const endDate = value.cycle === 'One time' ? startDate : value.end.trim() || null;
  if (!validDay(startDate) || startDate < '1000-01-01' || (endDate && !validDay(endDate))) {
    throw new Error('Use valid dates in YYYY-MM-DD format, starting in year 1000 or later.');
  }
  if (endDate && endDate < startDate) throw new Error('End date must be on or after the first date.');
  return { name, description: value.description.trim(), expectedAmountPaise, incomeType: value.source,
    frequency: value.cycle === 'One time' ? 'daily' : value.cycle, startDate, endDate };
}

export function status(p: IncomePlan, today: string) {
  if (archived(p)) return 'Archived';
  if (completed(p)) return 'Completed';
  if (!p.is_active) return 'Inactive';
  return p.end_date && p.end_date < today ? 'Completed' : 'Active';
}

export function windowFor(today: string, offset: number | 'history' | 'to date') {
  const date = new Date(today + 'T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + (offset === 'history' ? -11 : offset === 'to date' ? 0 : offset), 1);
  const from = date.toISOString().slice(0, 10);
  date.setUTCMonth(date.getUTCMonth() + 1, 0);
  return { from, to: typeof offset === 'number' ? date.toISOString().slice(0, 10) : today };
}

export type Selection = Parameters<typeof windowFor>[1];

export async function incomeDashboard(db: SQLiteDatabase, selection: Selection, today = localDay()) {
  const { from, to } = windowFor(today, selection);
  const plans = await listIncomePlans(db);
  // A combined forecast can overflow even when every source is valid.
  // Keep editing available without presenting a failed read as zero.
  const targets = await getIncomeTargetProgress(db, today).catch(() => null);
  const report = await getIncomeReport(db, from, to).catch(() => null);
  const difference = report ? report.actualPaise - report.expectedPaise : null;
  const rows = plans.map(plan => ({ plan, state: status(plan, today) }));
  // Keep just the closest dates per source. Full dates are generated on demand.
  const upcoming = [], past = [];
  for (const plan of await forecastPeriods(db,plans)) {
    if (!plan.is_active) continue;
    const dates = occurrenceDates(plan, from, to);
    const next = dates.findIndex(date => date >= today);
    if (next >= 0) upcoming.push({ plan, date: dates[next], count: dates.length - next });
    const count = next < 0 ? dates.length : next;
    if (count) past.push({ plan, date: dates[count - 1], count });
  }
  upcoming.sort((a, b) => a.date.localeCompare(b.date));
  past.sort((a, b) => b.date.localeCompare(a.date));
  return { today, from, to, rows, targets, report, difference, remaining: difference === null ? null : Math.max(0, -difference), upcoming, past };
}
