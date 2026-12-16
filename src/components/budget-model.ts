import type { SQLiteDatabase } from 'expo-sqlite';
import { updateBudgetAllocation } from '../core/budget-allocations';
import {
  advanceBudgetPeriodsThrough, calculateBudgetRemaining, getBudgetPeriodSummary, listBudgetPeriods,
  type BudgetPeriodSummary, type BudgetPeriodType, type BudgetRolloverMode,
} from '../core/budget-workflows';
import { activityView, all, loadActivity, localDay, parseAmount } from './transaction-model';

export type Budget = {
  id: string; name: string; period_type: BudgetPeriodType; is_active: number;
  is_recurring: number; rollover_mode: BudgetRolloverMode;
};
export type Allocation = BudgetPeriodSummary['allocations'][number];
export type Category = { id: string; name: string };
export type Definition = { id: string; category_id: string | null; limit_paise: number; name: string };
export const modes = {
  none: 'Start each period with its base allocation.',
  surplus: 'Carry unused funds forward. Overspending resets.',
  deficit: 'Deduct overspending from the next period. Unused funds reset.',
  both: 'Carry the full remainder forward, including any deficit.',
};

export function budgetAmount(value: string) {
  return /^0+(?:\.0{1,2})?$/.test(value.trim()) ? 0 : parseAmount(value);
}

export function usage(limit: number, carry: number, spent: number) {
  const available = calculateBudgetRemaining(limit, carry, 0);
  if (spent < 0) return { available, percent: 'Credit', status: 'Net adjustment', fill: 0 };
  const ratio = available > 0 ? spent / available : null;
  const status = spent > available ? 'Over budget' : available === 0 ? 'No funds' :
    spent === available ? 'At limit' : spent / available >= 0.8 ? 'Near limit' : 'On track';
  const percent = ratio === null ? '—' : Math.round(spent * 100 / available) + '%';
  return { available, percent, status, fill: ratio === null ? (spent ? 100 : 0) : Math.min(100, ratio * 100) };
}

export async function catalog(db: SQLiteDatabase) {
  return db.getAllAsync<Budget>(
    'SELECT id, name, period_type, rollover_mode, is_recurring, is_active FROM budgets ORDER BY is_active DESC, created_at DESC, id DESC'
  );
}

async function definitions(db: SQLiteDatabase, budgetId: string) {
  const overall = await db.getFirstAsync<Definition>(
    "SELECT id, name, category_id, limit_paise FROM budget_allocations WHERE budget_id = ? AND parent_allocation_id IS NULL AND allocation_type = 'overall'",
    budgetId
  );
  const children = overall ? await db.getAllAsync<Definition>(
    'SELECT id, name, category_id, limit_paise FROM budget_allocations WHERE budget_id = ? AND parent_allocation_id = ?',
    budgetId, overall.id
  ) : [];
  const categories = await db.getAllAsync<Category>("SELECT id, name FROM categories WHERE type = 'expense' ORDER BY name");
  return { overall, children, categories };
}

// Focus and catalog refresh can overlap on the same SQLite connection.
// Queue only overdue advances and recheck the period after the previous request.
const advancing = new WeakMap<SQLiteDatabase, Promise<void>>();

export async function budgetData(db: SQLiteDatabase, budget: Budget, today = localDay()) {
  let periods = await listBudgetPeriods(db, budget.id);
  const overdue = (rows: typeof periods) => rows.some(p => p.status === 'active' && p.period_end < today);
  if (budget.is_active && overdue(periods)) {
    const pending = advancing.get(db);
    const advance = async () => {
      if (!pending || overdue(await listBudgetPeriods(db, budget.id))) await advanceBudgetPeriodsThrough(db, budget.id, today);
    };
    const request = pending ? pending.then(advance, advance) : advance();
    advancing.set(db, request);
    try {
      await request;
    } finally {
      if (advancing.get(db) === request) advancing.delete(db);
    }
    periods = await listBudgetPeriods(db, budget.id);
  }
  return { budget, periods, ...await definitions(db, budget.id) };
}
export type Plan = Awaited<ReturnType<typeof budgetData>>;

export async function summaryFor(db: SQLiteDatabase, plan: Plan, id: string) {
  if (!plan.periods.some(p => p.id === id)) throw new Error('Unknown period.');
  const summary = await getBudgetPeriodSummary(db, id);
  if (!summary) throw new Error('Period unavailable.');
  return summary;
}

export async function related(db: SQLiteDatabase, summary: BudgetPeriodSummary, category: string) {
  const { entries } = await loadActivity(db);
  return activityView(entries, { ...all, type: 'expense', category,
    start: summary.period.period_start, end: summary.period.period_end }, '');
}

export function room(children: Definition[], limit: number, editing?: string) {
  return children.reduce((left, item) => item.id === editing ? left :
    calculateBudgetRemaining(left, 0, item.limit_paise), limit);
}

async function checkPeriod(db: SQLiteDatabase, budgetId: string, periodId: string) {
  const row = await db.getFirstAsync<{ id: string }>(
    `SELECT p.id FROM budget_periods p JOIN budgets b ON b.id = p.budget_id
     WHERE p.id = ? AND p.budget_id = ? AND p.status = 'active' AND b.is_active = 1 AND p.period_end >= ?`,
    periodId, budgetId, localDay()
  );
  if (!row) throw new Error('This period is no longer editable. Reopen the budget.');
}

// Creation and removal retain the original paired definition and active snapshot writes.
export async function saveAllocation(db: SQLiteDatabase, budgetId: string, periodId: string,
  categoryId: string, amount: number, editing?: string) {
  async function checked() {
    await checkPeriod(db, budgetId, periodId);
    const { overall, children, categories } = await definitions(db, budgetId);
    const category = categories.find(c => c.id === categoryId);
    if (!category || !overall) throw new Error('Select an expense category.');
    if (editing && !children.some(a => a.id === editing)) throw new Error('Allocation no longer exists.');
    if (children.some(a => a.category_id === categoryId && a.id !== editing)) throw new Error('Category already allocated.');
    if (!Number.isSafeInteger(amount) || amount < 0 || amount > room(children, overall.limit_paise, editing)) {
      throw new Error('Allocation exceeds the available base budget.');
    }
    return { category, overall };
  }
  if (editing) {
    const { category } = await checked();
    return updateBudgetAllocation(db, { budgetId, activePeriodId: periodId, allocationId: editing,
      categoryName: category.name, categoryId, limitPaise: amount });
  }
  await db.withTransactionAsync(async () => {
    const { category, overall } = await checked();
    const key = Date.now() + '_' + Math.random().toString(36).slice(2);
    const id = 'allocation_' + key;
    await db.runAsync(
      `INSERT INTO budget_allocations (id, budget_id, parent_allocation_id, category_id, name, allocation_type, limit_paise)
       VALUES (?, ?, ?, ?, ?, 'category', ?)`, id, budgetId, overall.id, categoryId, category.name, amount
    );
    await db.runAsync(
      `INSERT INTO budget_period_allocations (id, budget_period_id, allocation_id, allocation_name_snapshot, category_id_snapshot, limit_paise)
       VALUES (?, ?, ?, ?, ?, ?)`, 'period_allocation_' + key, periodId, id, category.name, categoryId, amount
    );
  });
}

export async function removeAllocation(db: SQLiteDatabase, budgetId: string, periodId: string, id: string) {
  await db.withTransactionAsync(async () => {
    await checkPeriod(db, budgetId, periodId);
    await db.runAsync('DELETE FROM budget_period_allocations WHERE allocation_id = ? AND budget_period_id = ?', id, periodId);
    const result = await db.runAsync(
      "DELETE FROM budget_allocations WHERE id = ? AND budget_id = ? AND allocation_type = 'category' AND parent_allocation_id IS NOT NULL",
      id, budgetId
    );
    if (result.changes !== 1) throw new Error('Allocation unavailable.');
  });
}
