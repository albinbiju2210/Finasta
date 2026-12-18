import type { SQLiteDatabase } from 'expo-sqlite';
import { getAccountBalances, getAvailableBalancePaise } from '../core/account-balances';
import { getBudgetPeriodSummary } from '../core/budget-workflows';
import { transaction } from '../core/database/ownership';
import { financeGroups, getLoanAnalyticsSummary } from '../core/financial-analytics';
import { totals } from '../core/personal';
import { reportSource, signedTotal } from '../core/report-source';
import { savingsHighlights } from '../core/savings-goals';
import { type Period, validatePeriod, shift } from './period';

async function flow(db: SQLiteDatabase, period: Period) {
  const groups = await financeGroups(db, period.from, period.to, false);
  const categories = new Map<string | null, { name: string; amount: number }>();
  let income = 0, expenses = 0;
  for (const row of groups) {
    if (row.kind === 'income') income = signedTotal(income, row.amount);
    else {
      expenses = signedTotal(expenses, row.amount);
      const category = categories.get(row.category) ?? { name: row.name ?? 'Uncategorized', amount: 0 };
      category.amount = signedTotal(category.amount, row.amount);
      categories.set(row.category, category);
    }
  }
  return { period, recorded: groups.length > 0, income, expenses, net: signedTotal(income, -expenses),
    categories: [...categories.values()].sort((a,b) => b.amount - a.amount).slice(0,5) };
}

// Dashboard loading advances periods. Never call it from this read path.
async function budgets(db: SQLiteDatabase, day: string) {
  const rows = await db.getAllAsync<{ name: string; period: string | null }>(
    `SELECT b.name, p.id AS period FROM budgets b LEFT JOIN budget_periods p
      ON b.id=p.budget_id AND p.status='active' AND ? BETWEEN p.period_start AND p.period_end
      WHERE b.is_active=1 ORDER BY b.created_at DESC, b.id LIMIT 5`, day);
  const result = [];
  for (const { name, period } of rows) {
    const s = period ? await getBudgetPeriodSummary(db,period) : null;
    result.push({ name, summary: s && {
      period: { from:s.period.period_start, to:s.period.period_end },
      spent:s.overallSpentPaise, remaining:s.overallRemainingPaise,
      limit:signedTotal(s.overallLimitPaise,s.overallRolloverInPaise),
    } });
  }
  return result;
}

const readers = {
  flow: (db: SQLiteDatabase, range: Period) => flow(db,range),
  accounts: async (db: SQLiteDatabase) => {
    const rows = await getAccountBalances(db);
    return { available:rows.some(a=>a.type!=='credit') ? getAvailableBalancePaise(rows) : null,
      accounts: rows.map(a => ({name:a.name, type:a.type, archived:!!a.archived_at,
        amount:a.type==='credit' ? a.liability_paise ?? null : a.current_balance_paise})) };
  },
  budgets: (db: SQLiteDatabase, _: Period, day: string) => budgets(db,day),
  savings: async (db: SQLiteDatabase) =>
    (await savingsHighlights(db)).map(({name,savedPaise,targetPaise})=>({name,savedPaise,targetPaise})),
  loans: getLoanAnalyticsSummary,
  personal: totals,
  upcoming: async (db: SQLiteDatabase, _: Period, day: string) => {
    const through = shift(day,29);
    const items = await db.getAllAsync<{name:string; due:string; scheduled:number; type:string}>(
      `SELECT name,next_due_date due,amount_paise scheduled,commitment_type type
       FROM financial_commitments WHERE is_active=1 AND next_due_date BETWEEN ? AND ?
       ORDER BY next_due_date,id LIMIT 5`,day,through);
    return { through, items };
  },
};
export type Tool = keyof typeof readers;
export type Results = { [K in Tool]: Awaited<ReturnType<typeof readers[K]>> };
export interface Registry {
  read<K extends Tool>(tool: K, period: Period): Promise<Results[K]>;
}

// Only the application composes this adapter. Consumers get no connection or query method.
export function withRegistry<T>(db: SQLiteDatabase, day: string, task:(tools:Registry)=>Promise<T>) {
  validatePeriod({from:day,to:day},day);
  return transaction(db,async tx=>{
    if (await reportSource(tx) !== 'card_report_entries') throw Error('Verified v8 required');
    let live = true;
    const tools:Registry = {
      async read<K extends Tool>(tool: K, period: Period) {
        if (!live || typeof tool !== 'string' || !Object.prototype.hasOwnProperty.call(readers,tool))
          throw Error('Unsupported tool');
        const range = validatePeriod(period,day);
        return await readers[tool](tx,range,day) as Results[K];
      },
    };
    try { return await task(Object.freeze(tools)); } finally { live=false; }
  });
}
