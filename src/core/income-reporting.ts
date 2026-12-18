import { periods } from './plan-revisions';
import { listIncomePlans } from './income-plans';
import { statement } from './database/ownership';
import { reportSource, personalEnabled, signedTotal } from './report-source';
import type { SQLiteDatabase } from 'expo-sqlite';

export type IncomeMonth = {
  month: string;
  actualPaise: number;
  expectedPaise: number;
};

export type IncomeReport = {
  fromDate: string;
  toDate: string;
  actualPaise: number;
  expectedPaise: number;
  byCategory: { categoryId: string | null; categoryName: string; amountPaise: number }[];
  months: IncomeMonth[];
};

export type IncomeTargetProgress = {
  id: string;
  name: string;
  targetAmountPaise: number;
  actualAmountPaise: number;
  startDate: string;
  endDate: string;
  periodType: 'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom';
};

type IncomePlanRow = { effective?:string; through?:string;
  name: string;
  expected_amount_paise: number;
  frequency: 'daily' | 'weekly' | 'monthly' | 'yearly' | 'irregular';
  start_date: string;
  end_date: string | null;
};

type TargetRow = {
  id: string;
  name: string;
  target_amount_paise: number;
  period_type: IncomeTargetProgress['periodType'];
  start_date: string;
  end_date: string | null;
};

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function utcDate(value: string): Date {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function formatDate(value: Date): string {
  return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, '0')}-${String(value.getUTCDate()).padStart(2, '0')}`;
}

function addMonthsClamped(anchor: string, monthOffset: number): string {
  const initial = utcDate(anchor);
  const monthIndex = initial.getUTCMonth() + monthOffset;
  const firstOfMonth = new Date(Date.UTC(initial.getUTCFullYear(), monthIndex, 1));
  const lastDay = new Date(Date.UTC(firstOfMonth.getUTCFullYear(), firstOfMonth.getUTCMonth() + 1, 0)).getUTCDate();
  firstOfMonth.setUTCDate(Math.min(initial.getUTCDate(), lastDay));
  return formatDate(firstOfMonth);
}

// Schedule previews and totals use the same inclusive, anchor-based recurrence.
export function occurrenceDates(plan: IncomePlanRow, from: string, to: string) {
  if (!validDate(from) || !validDate(to) || from > to || utcDate(to).getTime() - utcDate(from).getTime() > 366 * 86400000) {
    throw new Error('Choose a schedule of up to one year.');
  }
  const dates: string[] = [];
  countOccurrences(plan, from, to, dates);
  return dates;
}

function countOccurrences(plan: IncomePlanRow, from: string, to: string, dates?: string[]): number {
  if (plan.frequency === 'irregular') return 0;
  if(plan.effective&&from<plan.effective)from=plan.effective;
  if(plan.through&&to>plan.through)to=plan.through;
  const lower = plan.start_date > from ? plan.start_date : from;
  const upper = plan.end_date && plan.end_date < to ? plan.end_date : to;
  if (lower > upper) return 0;

  if (plan.frequency === 'daily' || plan.frequency === 'weekly') {
    const step = (plan.frequency === 'daily' ? 1 : 7) * 86400000;
    const anchor = utcDate(plan.start_date).getTime();
    const first = anchor + Math.ceil((utcDate(lower).getTime() - anchor) / step) * step;
    const count = Math.max(0, Math.floor((utcDate(upper).getTime() - first) / step) + 1);
    if (dates) {
      for (let i = 0; i < count; i++) dates.push(formatDate(new Date(first + i * step)));
    }
    return count;
  }

  let count = 0;
  const firstMonth = utcDate(lower);
  const lastMonth = utcDate(upper);
  const months = (lastMonth.getUTCFullYear() - firstMonth.getUTCFullYear()) * 12 + lastMonth.getUTCMonth() - firstMonth.getUTCMonth();
  const anchor = utcDate(plan.start_date);
  const anchorOffset = (firstMonth.getUTCFullYear() - anchor.getUTCFullYear()) * 12 + firstMonth.getUTCMonth() - anchor.getUTCMonth();
  for (let offset = 0; offset <= months; offset += 1) {
    const candidate = addMonthsClamped(plan.start_date, anchorOffset + offset);
    if (candidate < lower || candidate > upper) continue;
    const annualOccurrence = candidate.slice(5) === plan.start_date.slice(5) ||
      (plan.start_date.slice(5) === '02-29' && candidate.slice(5) === '02-28');
    if (plan.frequency === 'monthly' || annualOccurrence) {
      dates?.push(candidate);
      count += 1;
    }
  }
  return count;
}

function addPaise(total: number, amount: number): number {
  const next = total + amount;
  if (!Number.isSafeInteger(amount) || amount < 0 || !Number.isSafeInteger(next)) {
    throw new Error('Income amounts must be non-negative safe integer paise.');
  }
  return next;
}

// Per-plan expectations only. v6 receipts have no plan foreign key.
export async function planForecast(database: SQLiteDatabase, from: string, to: string) {
  if (!validDate(from) || !validDate(to) || from > to) throw new Error('Invalid forecast range.');
  const plans = personalEnabled(database)?await periods(database,await listIncomePlans(database)):await database.getAllAsync<IncomePlanRow & { id: string }>(
    `SELECT id, name, expected_amount_paise, frequency, start_date, end_date
     FROM income_plans WHERE is_active = 1 AND start_date <= ?
       AND (end_date IS NULL OR end_date >= ?) ORDER BY name,id`, to, from);
  const items = plans.filter(p=>p.start_date<=to&&(!p.end_date||p.end_date>=from)&&(!p.effective||p.effective<=to)&&(!p.through||p.through>=from)).map(plan => {
    const count = countOccurrences(plan, from, to);
    return { ...plan, count, expected: addPaise(0, plan.expected_amount_paise * count) };
  });
  return { items, total: items.reduce((sum, item) => addPaise(sum, item.expected), 0) };
}

export async function getIncomeReport(
  database: SQLiteDatabase,
  fromDate: string,
  toDate: string
): Promise<IncomeReport> {
  if (!validDate(fromDate) || !validDate(toDate) || fromDate > toDate) {
    throw new Error('Enter a valid income reporting date range.');
  }
  const actualRows = await database.getAllAsync<{
    category_id: string | null;
    category_name: string | null;
    amount_paise: number;
  }>(
    `SELECT t.category_id, c.name AS category_name, SUM(t.amount_paise) AS amount_paise
     FROM ${await reportSource(database)} t
     INNER JOIN accounts a ON a.id = t.account_id
     LEFT JOIN categories c ON c.id = t.category_id
     WHERE t.type = 'income' AND a.type != 'credit'
       AND substr(t.occurred_at, 1, 10) >= ? AND substr(t.occurred_at, 1, 10) <= ?
     GROUP BY t.category_id, c.name`,
    fromDate, toDate
  );
  const actualByMonthRows = await database.getAllAsync<{ month: string; amount_paise: number }>(
    `SELECT substr(t.occurred_at, 1, 7) AS month, SUM(t.amount_paise) AS amount_paise
     FROM ${await reportSource(database)} t INNER JOIN accounts a ON a.id = t.account_id
     WHERE t.type = 'income' AND a.type != 'credit'
       AND substr(t.occurred_at, 1, 10) >= ? AND substr(t.occurred_at, 1, 10) <= ?
     GROUP BY substr(t.occurred_at, 1, 7)`,
    fromDate, toDate
  );

  const monthKeys: string[] = [];
  const cursor = new Date(Date.UTC(utcDate(fromDate).getUTCFullYear(), utcDate(fromDate).getUTCMonth(), 1));
  const endMonth = `${toDate.slice(0, 7)}`;
  while (formatDate(cursor).slice(0, 7) <= endMonth) {
    monthKeys.push(formatDate(cursor).slice(0, 7));
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    if (monthKeys.length > 120) throw new Error('Income report range cannot exceed 120 months.');
  }

  const plans = personalEnabled(database)?await periods(database,await listIncomePlans(database)):await database.getAllAsync<IncomePlanRow>(
    `SELECT name, expected_amount_paise, frequency, start_date, end_date
     FROM income_plans WHERE is_active = 1 AND start_date <= ?
       AND (end_date IS NULL OR end_date >= ?)`,
    toDate, fromDate
  );
  const months = monthKeys.map((month) => {
    const monthFrom = month === fromDate.slice(0, 7) ? fromDate : `${month}-01`;
    const [year, monthNumber] = month.split('-').map(Number);
    const monthLastDate = formatDate(new Date(Date.UTC(year, monthNumber, 0)));
    const monthTo = month === toDate.slice(0, 7) ? toDate : monthLastDate;
    const actualPaise = actualByMonthRows.find((row) => row.month === month)?.amount_paise ?? 0;
    const expectedPaise = plans.reduce((total, plan) => addPaise(total,
      plan.expected_amount_paise * countOccurrences(plan, monthFrom, monthTo)), 0);
    return { month, actualPaise, expectedPaise };
  });
  const byCategory = actualRows.map((row) => ({
    categoryId: row.category_id,
    categoryName: row.category_name ?? 'Uncategorized income',
    amountPaise: row.amount_paise,
  })).sort((a, b) => b.amountPaise - a.amountPaise);
  const accumulate = personalEnabled(database) ? signedTotal : addPaise;
  const actualPaise = byCategory.reduce((total, row) => accumulate(total, row.amountPaise), 0);
  const expectedPaise = months.reduce((total, row) => addPaise(total, row.expectedPaise), 0);
  return { fromDate, toDate, actualPaise, expectedPaise, byCategory, months };
}

function getTargetWindow(target: TargetRow, asOfDate: string): { start: string; end: string } | null {
  if (asOfDate < target.start_date || (target.end_date && asOfDate > target.end_date)) return null;
  const date = utcDate(asOfDate);
  let start: Date;
  let end: Date;
  switch (target.period_type) {
    case 'daily':
      start = date; end = date; break;
    case 'weekly': {
      const weekday = (date.getUTCDay() + 6) % 7;
      start = new Date(date); start.setUTCDate(date.getUTCDate() - weekday);
      end = new Date(start); end.setUTCDate(start.getUTCDate() + 6);
      break;
    }
    case 'monthly':
      start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
      end = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0));
      break;
    case 'yearly':
      start = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
      end = new Date(Date.UTC(date.getUTCFullYear(), 11, 31));
      break;
    case 'custom':
      if (!target.end_date) return null;
      start = utcDate(target.start_date); end = utcDate(target.end_date); break;
  }
  const startDate = formatDate(start) < target.start_date ? target.start_date : formatDate(start);
  const endDate = target.end_date && formatDate(end) > target.end_date ? target.end_date : formatDate(end);
  return { start: startDate, end: endDate };
}

export async function getIncomeTargetProgress(
  database: SQLiteDatabase,
  asOfDate: string
): Promise<IncomeTargetProgress[]> {
  if (!validDate(asOfDate)) throw new Error('Enter a valid date for income target progress.');
  const targetSource = await reportSource(database);
  const targets = await database.getAllAsync<TargetRow>(
    `SELECT id, name, target_amount_paise, period_type, start_date, end_date
     FROM income_targets WHERE is_active = 1 ORDER BY created_at DESC`
  );
  const results: IncomeTargetProgress[] = [];
  for (const target of targets) {
    const window = getTargetWindow(target, asOfDate);
    if (!window) continue;
    const actual = await database.getFirstAsync<{ amount_paise: number | null }>(
      `SELECT SUM(t.amount_paise) AS amount_paise
       FROM ${targetSource} t INNER JOIN accounts a ON a.id = t.account_id
       WHERE t.type = 'income' AND a.type != 'credit'
         AND substr(t.occurred_at, 1, 10) >= ? AND substr(t.occurred_at, 1, 10) <= ?`,
      window.start, window.end
    );
    const actualAmountPaise = actual?.amount_paise ?? 0;
    (personalEnabled(database) ? signedTotal : addPaise)(0, actualAmountPaise);
    results.push({
      id: target.id, name: target.name, targetAmountPaise: target.target_amount_paise,
      actualAmountPaise, startDate: window.start,
      endDate: window.end, periodType: target.period_type,
    });
  }
  return results;
}

export async function createIncomeTarget(
  database: SQLiteDatabase,
  input: { name: string; targetAmountPaise: number; periodType: IncomeTargetProgress['periodType']; startDate: string; endDate?: string | null }
): Promise<string> {
  const name = input.name.trim();
  if (!name || !Number.isSafeInteger(input.targetAmountPaise) || input.targetAmountPaise <= 0 || !validDate(input.startDate)) {
    throw new Error('Enter a name, a positive whole-paise target, and a valid start date.');
  }
  if (input.periodType === 'custom' && (!input.endDate || !validDate(input.endDate) || input.endDate < input.startDate)) {
    throw new Error('Custom targets need a valid end date on or after the start date.');
  }
  if (input.endDate && !validDate(input.endDate)) throw new Error('Enter a valid target end date.');
  if (input.endDate && input.endDate < input.startDate) throw new Error('Target end date cannot be before its start date.');
  let id: string | null = null;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const candidate = `income_target_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const existing = await database.getFirstAsync<{ id: string }>('SELECT id FROM income_targets WHERE id = ?', candidate);
    if (!existing) { id = candidate; break; }
  }
  if (!id) throw new Error('Could not create a unique income target ID.');
  await statement(database,
    `INSERT INTO income_targets (id, name, target_amount_paise, period_type, start_date, end_date)
     VALUES (?, ?, ?, ?, ?, ?)`,
    id, name, input.targetAmountPaise, input.periodType, input.startDate, input.endDate ?? null
  );
  return id;
}

export async function setIncomeTargetActive(
  database: SQLiteDatabase,
  targetId: string,
  active: boolean
): Promise<void> {
  if (!targetId.trim()) throw new Error('Income target ID is required.');
  const result = await statement(database,
    'UPDATE income_targets SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
    active ? 1 : 0,
    targetId
  );
  if (result.changes !== 1) throw new Error('Income target was not found.');
}
