import { statement } from './database/ownership';
import { reportSource, personalEnabled, signedTotal } from './report-source';
import type { SQLiteDatabase } from 'expo-sqlite';

export type BudgetPeriodType =
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'quarterly'
  | 'yearly'
  | 'custom';
export type BudgetRolloverMode = 'none' | 'surplus' | 'deficit' | 'both';

export type BudgetDefinitionInput = {
  name: string;
  periodType: BudgetPeriodType;
  startDate: string;
  customEndDate?: string;
  totalLimitPaise: number;
  rolloverMode?: BudgetRolloverMode;
  isRecurring?: boolean;
};

export type BudgetPeriod = {
  id: string;
  budget_id: string;
  period_start: string;
  period_end: string;
  status: 'active' | 'closed';
  rollover_in_paise: number;
};

export type BudgetPeriodSummary = {
  period: BudgetPeriod;
  overallLimitPaise: number;
  overallRolloverInPaise: number;
  lateInterestPaise?: number;
  appliedInterestPaise?: number;
  overallSpentPaise: number;
  overallRemainingPaise: number;
  categorySpending: Map<string, number>;
  allocations: {
    id: string | null;
    name: string;
    categoryId: string | null;
    limitPaise: number;
    rolloverInPaise: number;
    spentPaise: number;
    remainingPaise: number;
  }[];
};

type BudgetRow = {
  id: string;
  name: string;
  period_type: BudgetPeriodType;
  start_date: string;
  end_date: string | null;
  is_recurring: number;
  rollover_mode: BudgetRolloverMode;
  is_active: number;
};

type SnapshotRow = {
  allocation_id: string | null;
  allocation_name_snapshot: string;
  category_id_snapshot: string | null;
  limit_paise: number;
  rollover_in_paise: number;
  allocation_type: string | null;
};

type ExpenseRow = {
  category_id: string | null;
  shifted: number;
  budget_expense_paise: number;
};

function createId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function isValidBudgetDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function toDate(value: string): Date {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function formatDate(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

export function addBudgetDays(dateOnly: string, days: number): string {
  if (!isValidBudgetDate(dateOnly) || !Number.isInteger(days)) {
    throw new Error('A valid budget date and whole-day offset are required.');
  }
  const date = toDate(dateOnly);
  date.setUTCDate(date.getUTCDate() + days);
  return formatDate(date);
}

export function getBudgetPeriodEnd(
  periodType: BudgetPeriodType,
  startDate: string,
  customEndDate?: string
): string {
  if (!isValidBudgetDate(startDate)) throw new Error('Enter a valid budget start date.');
  if (periodType === 'custom') {
    if (!customEndDate || !isValidBudgetDate(customEndDate) || customEndDate < startDate) {
      throw new Error('Enter a custom end date on or after the start date.');
    }
    return customEndDate;
  }

  const start = toDate(startDate);
  const end = new Date(start);
  switch (periodType) {
    case 'daily':
      return startDate;
    case 'weekly':
      end.setUTCDate(end.getUTCDate() + 6);
      break;
    case 'monthly':
      end.setUTCMonth(end.getUTCMonth() + 1, 0);
      break;
    case 'quarterly':
      end.setUTCMonth(end.getUTCMonth() + 3, 0);
      break;
    case 'yearly':
      end.setUTCFullYear(end.getUTCFullYear() + 1);
      end.setUTCDate(end.getUTCDate() - 1);
      break;
  }
  return formatDate(end);
}

export function getBudgetRollover(
  mode: BudgetRolloverMode,
  limitPaise: number,
  rolloverInPaise: number,
  spentPaise: number
): number {
  if (!Number.isSafeInteger(limitPaise) || limitPaise < 0 ||
      !Number.isSafeInteger(rolloverInPaise) || !Number.isSafeInteger(spentPaise) || spentPaise < 0) {
    throw new Error('Budget amounts must be valid safe integer paise.');
  }
  const remainder = signedTotal(signedTotal(limitPaise, rolloverInPaise), -spentPaise);
  if (!Number.isSafeInteger(remainder)) throw new Error('Budget remainder exceeds the supported amount.');
  switch (mode) {
    case 'none': return 0;
    case 'surplus': return Math.max(remainder, 0);
    case 'deficit': return Math.min(remainder, 0);
    case 'both': return remainder;
  }
}

export function calculateBudgetRemaining(
  limitPaise: number,
  rolloverInPaise: number,
  spentPaise: number
): number {
  if (!Number.isSafeInteger(limitPaise) || limitPaise < 0 || !Number.isSafeInteger(rolloverInPaise) || !Number.isSafeInteger(spentPaise) || spentPaise < 0) {
    throw new Error('Budget amounts must be safe integer paise.');
  }
  const remaining = signedTotal(signedTotal(limitPaise, rolloverInPaise), -spentPaise);
  if (!Number.isSafeInteger(remaining)) throw new Error('Budget remainder exceeds the supported amount.');
  return remaining;
}

export async function createBudget(
  database: SQLiteDatabase,
  input: BudgetDefinitionInput
): Promise<string> {
  const name = input.name.trim();
  if (!name) throw new Error('Enter a budget name.');
  if (!Number.isSafeInteger(input.totalLimitPaise) || input.totalLimitPaise < 0) {
    throw new Error('Enter a valid non-negative budget amount.');
  }
  if (!isValidBudgetDate(input.startDate)) throw new Error('Enter a valid budget start date.');
  if (input.periodType === 'custom' && !input.customEndDate) {
    throw new Error('Enter an end date for a custom budget period.');
  }
  const periodEnd = getBudgetPeriodEnd(input.periodType, input.startDate, input.customEndDate);
  const rolloverMode = input.rolloverMode ?? 'none';
  const isRecurring = input.isRecurring === undefined
    ? input.periodType === 'custom' ? 0 : 1
    : input.isRecurring ? 1 : 0;
  const budgetId = createId('budget');
  const allocationId = createId('allocation');
  const periodId = createId('budget_period');
  const snapshotId = createId('budget_period_allocation');

  await database.withTransactionAsync(async () => {
    await database.runAsync(
      `INSERT INTO budgets (
        id, name, period_type, start_date, end_date,
        is_recurring, rollover_mode, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
      budgetId, name, input.periodType, input.startDate, periodEnd,
      isRecurring, rolloverMode
    );
    await database.runAsync(
      `INSERT INTO budget_allocations (
        id, budget_id, name, allocation_type, limit_paise
      ) VALUES (?, ?, ?, 'overall', ?)`,
      allocationId, budgetId, 'Overall budget', input.totalLimitPaise
    );
    await database.runAsync(
      `INSERT INTO budget_periods (
        id, budget_id, period_start, period_end, status,
        configuration_snapshot_json
      ) VALUES (?, ?, ?, ?, 'active', ?)`,
      periodId, budgetId, input.startDate, periodEnd,
      JSON.stringify({ name, periodType: input.periodType, rolloverMode })
    );
    await database.runAsync(
      `INSERT INTO budget_period_allocations (
        id, budget_period_id, allocation_id,
        allocation_name_snapshot, category_id_snapshot,
        limit_paise, rollover_in_paise
      ) VALUES (?, ?, ?, 'Overall budget', NULL, ?, 0)`,
      snapshotId, periodId, allocationId, input.totalLimitPaise
    );
  });
  return budgetId;
}

export async function listBudgetPeriods(
  database: SQLiteDatabase,
  budgetId: string
): Promise<BudgetPeriod[]> {
  if (!budgetId.trim()) throw new Error('A budget ID is required.');
  return database.getAllAsync<BudgetPeriod>(
    `SELECT id, budget_id, period_start, period_end, status, rollover_in_paise
     FROM budget_periods WHERE budget_id = ?
     ORDER BY period_start DESC`,
    budgetId
  );
}

async function getPeriodRows(database: SQLiteDatabase, periodId: string): Promise<{
  period: BudgetPeriod | null;
  snapshots: SnapshotRow[];
}> {
  const period = await database.getFirstAsync<BudgetPeriod>(
    `SELECT id, budget_id, period_start, period_end, status, rollover_in_paise
     FROM budget_periods WHERE id = ?`, periodId
  );
  if (!period) return { period: null, snapshots: [] };
  const snapshots = await database.getAllAsync<SnapshotRow>(
    `SELECT s.allocation_id, s.allocation_name_snapshot,
       s.category_id_snapshot, s.limit_paise, s.rollover_in_paise,
       a.allocation_type
     FROM budget_period_allocations s
     LEFT JOIN budget_allocations a ON a.id = s.allocation_id
     WHERE s.budget_period_id = ?
     ORDER BY CASE WHEN a.allocation_type = 'overall'
       OR s.allocation_name_snapshot = 'Overall budget' THEN 0 ELSE 1 END,
       s.allocation_name_snapshot COLLATE NOCASE`,
    periodId
  );
  return { period, snapshots };
}

async function getPeriodExpenses(
  database: SQLiteDatabase,
  period: BudgetPeriod
): Promise<ExpenseRow[]> {
  const source = await reportSource(database);
  const ledger = source === 'personal_report_entries';
  // Each budget freezes attribution independently. Only interest arriving after
  // its period closed moves to the local posting day for this budget.
  return database.getAllAsync<ExpenseRow>(
    `SELECT t.category_id, ${ledger ? "late.transaction_id IS NOT NULL" : "0"} shifted,
       CASE
         WHEN cp.id IS NULL THEN t.amount_paise
         WHEN fc.commitment_type = 'emi' THEN
           COALESCE(cp.interest_paid_paise, 0) + COALESCE((
             SELECT SUM(cpa.interest_paid_paise)
             FROM commitment_payment_allocations cpa
             WHERE cpa.payment_id = cp.id
           ), 0)
         ELSE t.amount_paise
       END AS budget_expense_paise
     FROM ${source} t
     ${ledger ? `LEFT JOIN (SELECT l.transaction_id,
         max(l.posted_day, date(p.period_end,'+1 day')) posted_day
       FROM personal_late_interest l JOIN budget_periods p ON p.id=l.period_id WHERE p.budget_id=?) late ON late.transaction_id=t.id` : ''}
     LEFT JOIN commitment_payments cp ON cp.transaction_id = t.id
     LEFT JOIN financial_commitments fc ON fc.id = cp.commitment_id
     WHERE t.type = 'expense'
       AND ${ledger ? "coalesce(late.posted_day,substr(t.occurred_at,1,10))" : "substr(t.occurred_at,1,10)"} BETWEEN ? AND ?`,
    ...(ledger ? [period.budget_id] : []),
    period.period_start,
    period.period_end
  );
}

function addSafe(total: number, amount: number): number {
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error('Expense totals must be non-negative safe integer paise.');
  const result = total + amount;
  if (!Number.isSafeInteger(result)) throw new Error('Budget spending exceeds the supported amount.');
  return result;
}

// A negative net is a correction credit, not a negative raw spend.
// Pass that credit as additional funds to the existing remaining/rollover rules.
function adjusted(carry: number, net: number): [number, number] {
  return net < 0 ? [signedTotal(carry, -net), 0] : [carry, net];
}

export async function getBudgetPeriodSummary(
  database: SQLiteDatabase,
  periodId: string
): Promise<BudgetPeriodSummary | null> {
  if (!periodId.trim()) throw new Error('A budget period ID is required.');
  const { period, snapshots } = await getPeriodRows(database, periodId);
  if (!period) return null;
  const expenses = await getPeriodExpenses(database, period);
  const categorySpending = new Map<string, number>();
  const accumulate = personalEnabled(database) ? signedTotal : addSafe;
  const lateInterestPaise = personalEnabled(database) && period.status==='closed'
    ? (await database.getFirstAsync<{n:number}>(`SELECT sum(o.adjustment) n FROM personal_late_interest l
        JOIN personal_postings o ON o.transaction_id=l.transaction_id WHERE l.period_id=?`, period.id))?.n ?? 0 : 0;
  let appliedInterestPaise = 0;
  let overallSpentPaise = 0;
  for (const expense of expenses) {
    const value = expense.budget_expense_paise;
    if (expense.shifted) appliedInterestPaise = accumulate(appliedInterestPaise,value);
    overallSpentPaise = accumulate(overallSpentPaise, value);
    if (expense.category_id) {
      categorySpending.set(
        expense.category_id,
        accumulate(categorySpending.get(expense.category_id) ?? 0, value)
      );
    }
  }

  const overall = snapshots.find((row) =>
    row.allocation_type === 'overall' || row.allocation_name_snapshot === 'Overall budget'
  );
  const allocations = snapshots.map((row) => {
    const spentPaise = row.allocation_type === 'overall' || row.allocation_name_snapshot === 'Overall budget'
      ? overallSpentPaise
      : row.category_id_snapshot
        ? categorySpending.get(row.category_id_snapshot) ?? 0
        : 0;
    return {
      id: row.allocation_id,
      name: row.allocation_name_snapshot,
      categoryId: row.category_id_snapshot,
      limitPaise: row.limit_paise,
      rolloverInPaise: row.rollover_in_paise,
      spentPaise,
      remainingPaise: calculateBudgetRemaining(row.limit_paise, ...adjusted(row.rollover_in_paise, spentPaise)),
    };
  });

  return {
    period,
    overallLimitPaise: overall?.limit_paise ?? 0,
    overallRolloverInPaise: period.rollover_in_paise,
    ...(lateInterestPaise ? {lateInterestPaise} : {}),
    ...(appliedInterestPaise ? {appliedInterestPaise} : {}),
    overallSpentPaise,
    overallRemainingPaise: calculateBudgetRemaining(
      overall?.limit_paise ?? 0,
      ...adjusted(period.rollover_in_paise, overallSpentPaise)
    ),
    categorySpending,
    allocations,
  };
}

async function advanceOnePeriod(
  database: SQLiteDatabase,
  budget: BudgetRow,
  period: BudgetPeriod
): Promise<BudgetPeriod | null> {
  const summary = await getBudgetPeriodSummary(database, period.id);
  if (!summary) throw new Error('Budget period was not found.');
  await database.runAsync(
    `UPDATE budget_periods SET status = 'closed'
     WHERE id = ? AND status = 'active'`,
    period.id
  );
  if (budget.is_recurring !== 1) return null;

  const nextStart = addBudgetDays(period.period_end, 1);
  const customDurationMinusOne = Math.round(
    (toDate(budget.end_date ?? period.period_end).getTime() - toDate(budget.start_date).getTime()) / 86400000
  );
  const nextEnd = budget.period_type === 'custom'
    ? addBudgetDays(nextStart, customDurationMinusOne)
    : getBudgetPeriodEnd(budget.period_type, nextStart);
  const nextPeriodId = createId('budget_period');
  const carryByAllocation = new Map<string, number>();
  let overallCarry = 0;
  for (const allocation of summary.allocations) {
    const rollover = getBudgetRollover(
      budget.rollover_mode,
      allocation.limitPaise,
      ...adjusted(allocation.rolloverInPaise, allocation.spentPaise)
    );
    if (allocation.name === 'Overall budget') overallCarry = rollover;
    if (allocation.id) carryByAllocation.set(allocation.id, rollover);
  }

  await database.runAsync(
    `INSERT INTO budget_periods (
      id, budget_id, period_start, period_end, status,
      rollover_in_paise, configuration_snapshot_json
    ) VALUES (?, ?, ?, ?, 'active', ?, ?)`,
    nextPeriodId,
    budget.id,
    nextStart,
    nextEnd,
    overallCarry,
    JSON.stringify({ name: budget.name, periodType: budget.period_type, rolloverMode: budget.rollover_mode })
  );

  const definitions = await database.getAllAsync<{
    id: string;
    name: string;
    category_id: string | null;
    limit_paise: number;
    allocation_type: string;
  }>(
    `SELECT id, name, category_id, limit_paise, allocation_type
     FROM budget_allocations WHERE budget_id = ?
     ORDER BY CASE WHEN allocation_type = 'overall' THEN 0 ELSE 1 END,
       priority DESC, created_at ASC`,
    budget.id
  );
  for (const allocation of definitions) {
    await database.runAsync(
      `INSERT INTO budget_period_allocations (
        id, budget_period_id, allocation_id, allocation_name_snapshot,
        category_id_snapshot, limit_paise, rollover_in_paise
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      createId('budget_period_allocation'),
      nextPeriodId,
      allocation.id,
      allocation.name,
      allocation.category_id,
      allocation.limit_paise,
      carryByAllocation.get(allocation.id) ?? 0
    );
  }

  return {
    id: nextPeriodId,
    budget_id: budget.id,
    period_start: nextStart,
    period_end: nextEnd,
    status: 'active',
    rollover_in_paise: overallCarry,
  };
}

/** Close overdue periods and create all missed recurring periods atomically. */
export async function advanceBudgetPeriodsThrough(
  database: SQLiteDatabase,
  budgetId: string,
  throughDate: string
): Promise<number> {
  if (!budgetId.trim()) throw new Error('A budget ID is required.');
  if (!isValidBudgetDate(throughDate)) throw new Error('Enter a valid advancement date.');
  let advanced = 0;
  await database.withTransactionAsync(async () => {
    const budget = await database.getFirstAsync<BudgetRow>(
      `SELECT id, name, period_type, start_date, end_date, is_recurring,
              rollover_mode, is_active FROM budgets WHERE id = ?`,
      budgetId
    );
    if (!budget) throw new Error('Budget was not found.');
    if (budget.is_active !== 1) return;

    let period = await database.getFirstAsync<BudgetPeriod>(
      `SELECT id, budget_id, period_start, period_end, status, rollover_in_paise
       FROM budget_periods WHERE budget_id = ? AND status = 'active'
       ORDER BY period_start DESC LIMIT 1`,
      budgetId
    );
    while (period && period.period_end < throughDate) {
      period = await advanceOnePeriod(database, budget, period);
      advanced += 1;
    }
  });
  return advanced;
}

export async function updateBudgetDefinition(
  database: SQLiteDatabase,
  input: {
    budgetId: string;
    name: string;
    totalLimitPaise: number;
    rolloverMode: BudgetRolloverMode;
  }
): Promise<void> {
  const name = input.name.trim();
  if (!input.budgetId.trim() || !name) throw new Error('Enter a budget name.');
  if (!Number.isSafeInteger(input.totalLimitPaise) || input.totalLimitPaise < 0) {
    throw new Error('Enter a valid non-negative budget amount.');
  }
  await database.withTransactionAsync(async () => {
    const allocation = await database.getFirstAsync<{ id: string }>(
      `SELECT id FROM budget_allocations
       WHERE budget_id = ? AND parent_allocation_id IS NULL
         AND allocation_type = 'overall'`,
      input.budgetId
    );
    if (!allocation) throw new Error('Overall budget allocation was not found.');
    const children = await database.getFirstAsync<{ total_paise: number }>(
      `SELECT COALESCE(SUM(limit_paise), 0) AS total_paise
       FROM budget_allocations WHERE parent_allocation_id = ?`,
      allocation.id
    );
    if ((children?.total_paise ?? 0) > input.totalLimitPaise) {
      throw new Error('The overall budget cannot be lower than its category allocations.');
    }
    const result = await database.runAsync(
      `UPDATE budgets SET name = ?, rollover_mode = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND is_active = 1`,
      name, input.rolloverMode, input.budgetId
    );
    if (result.changes !== 1) throw new Error('Active budget was not found.');
    await database.runAsync(
      `UPDATE budget_allocations SET limit_paise = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      input.totalLimitPaise, allocation.id
    );
    const activePeriod = await database.getFirstAsync<{ id: string }>(
      `SELECT id FROM budget_periods WHERE budget_id = ? AND status = 'active'
       ORDER BY period_start DESC LIMIT 1`,
      input.budgetId
    );
    if (activePeriod) {
      await database.runAsync(
        `UPDATE budget_period_allocations SET limit_paise = ?
         WHERE budget_period_id = ? AND allocation_id = ?`,
        input.totalLimitPaise, activePeriod.id, allocation.id
      );
    }
  });
}

export async function setBudgetArchived(
  database: SQLiteDatabase,
  budgetId: string,
  archived: boolean
): Promise<void> {
  if (!budgetId.trim()) throw new Error('A budget ID is required.');
  const result = await statement(database,
    `UPDATE budgets SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    archived ? 0 : 1,
    budgetId
  );
  if (result.changes !== 1) throw new Error('Budget was not found.');
}
