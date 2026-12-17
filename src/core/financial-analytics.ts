import { totals } from './personal';
import { reportSource, personalEnabled, signedTotal } from './report-source';
import { savingsHighlights } from './savings-goals';
import type { SQLiteDatabase } from 'expo-sqlite';
import { advanceBudgetPeriodsThrough, getBudgetPeriodSummary } from './budget-workflows';

// Home lists gross cash movements. Never label an explicitly linked advance
// as income or spending, even though its transaction carries a direction.
export async function getRecentMovements(database: SQLiteDatabase) {
  await reportSource(database);
  return database.getAllAsync<{
    id: string;
    description: string;
    category_name: string;
    type: 'income' | 'expense';
    amount_paise: number;
    occurred_at: string;
  }>(`
    SELECT t.id, t.description, t.type, t.amount_paise, t.occurred_at,
      CASE WHEN o.id IS NOT NULL THEN 'Debts & Receivables'
           ELSE COALESCE(c.name, t.type) END AS category_name
    FROM transactions t
    LEFT JOIN personal_operations o ON o.transaction_id = t.id
    LEFT JOIN categories c ON c.id = t.category_id
    INNER JOIN accounts a ON a.id = t.account_id
    WHERE t.type != 'income' OR a.type != 'credit'
    ORDER BY t.occurred_at DESC, t.created_at DESC, t.rowid DESC
    LIMIT 4
  `);
}

export type MonthlyFinanceOverview = {
  incomePaise: number;
  expensesPaise: number;
  netPaise: number;
  expenseByCategory: { categoryId: string | null; categoryName: string; amountPaise: number }[];
};

export type DashboardHighlights = {
  personal?: Awaited<ReturnType<typeof totals>>;
  budgets: { id: string; name: string; spentPaise: number; remainingPaise: number; limitPaise: number }[];
  commitments: { id: string; name: string; amountPaise: number; dueDate: string; type: string }[];
  savingsGoals: { id: string; name: string; savedPaise: number; targetPaise: number }[];
};

export type LoanAnalyticsSummary = {
  outstandingPrincipalPaise: number | null;
  interestPaidPaise: number;
};

function isDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function safeAdd(total: number, amount: number): number {
  const result = total + amount;
  if (!Number.isSafeInteger(amount) || amount < 0 || !Number.isSafeInteger(result)) {
    throw new Error('Analytics totals exceed supported integer paise.');
  }
  return result;
}

export const EXPENSE_AMOUNT_SQL = `CASE
  WHEN NOT EXISTS (SELECT 1 FROM commitment_payments cp0 WHERE cp0.transaction_id = t.id)
    THEN t.amount_paise
  WHEN (SELECT fc0.commitment_type
        FROM commitment_payments cp0
        JOIN financial_commitments fc0 ON fc0.id = cp0.commitment_id
        WHERE cp0.transaction_id = t.id LIMIT 1) = 'emi'
    THEN COALESCE((SELECT cp1.interest_paid_paise FROM commitment_payments cp1
                   WHERE cp1.transaction_id = t.id LIMIT 1), 0)
       + COALESCE((SELECT SUM(cpa.interest_paid_paise)
                   FROM commitment_payment_allocations cpa
                   JOIN commitment_payments cp2 ON cp2.id = cpa.payment_id
                   WHERE cp2.transaction_id = t.id), 0)
  ELSE t.amount_paise
END`;

async function checkRange(database: SQLiteDatabase, fromDate: string, toDate: string) {
  if (!isDateOnly(fromDate) || !isDateOnly(toDate) || fromDate > toDate) {
    throw new Error('Enter a valid analytics date range.');
  }
  const duplicateLink = await database.getFirstAsync<{ id: string }>(
    `SELECT t.id FROM ${await reportSource(database)} t
     JOIN commitment_payments cp ON cp.transaction_id = t.id
     WHERE t.type = 'expense' AND substr(t.occurred_at, 1, 10) BETWEEN ? AND ?
     GROUP BY t.id HAVING COUNT(cp.id) > 1 LIMIT 1`,
    fromDate, toDate
  );
  if (duplicateLink) throw new Error(`Expense transaction ${duplicateLink.id} has multiple linked commitment payments.`);
}

const recordedIncome = "t.type = 'income' AND a.type != 'credit'";

export type FinanceGroup = {
  bucket: string; account: string; category: string | null; name: string | null;
  kind: 'income' | 'expense'; amount: number; entries: number;
};

// Same eligibility, duplicate protection and interest expression as Home.
// Aggregate before crossing the SQLite bridge, retaining missing categories.
export async function financeGroups(database: SQLiteDatabase, from: string, to: string, daily: boolean) {
  await checkRange(database, from, to);
  const rows = await database.getAllAsync<FinanceGroup>(`
    SELECT substr(t.occurred_at,1,?) AS bucket, t.account_id AS account,
      t.category_id AS category, c.name, t.type AS kind, COUNT(*) AS entries,
      SUM(CASE WHEN t.type='expense' THEN ${EXPENSE_AMOUNT_SQL} ELSE t.amount_paise END) AS amount
    FROM ${await reportSource(database)} t LEFT JOIN accounts a ON a.id=t.account_id
    LEFT JOIN categories c ON c.id=t.category_id
    WHERE substr(t.occurred_at,1,10) BETWEEN ? AND ?
      AND (t.type='expense' OR (${recordedIncome}))
    GROUP BY bucket,t.account_id,t.category_id,t.type ORDER BY bucket`, daily ? 10 : 7, from, to);
  for (const row of rows) (personalEnabled(database) ? signedTotal : safeAdd)(0, row.amount);
  return rows;
}

export { safeAdd as addReportPaise };

export async function getMonthlyFinanceOverview(
  database: SQLiteDatabase,
  fromDate: string,
  toDate: string
): Promise<MonthlyFinanceOverview> {
  await checkRange(database, fromDate, toDate);
  const accumulate = personalEnabled(database) ? signedTotal : safeAdd;
  const incomeRows = await database.getAllAsync<{ amount_paise: number }>(
    `SELECT t.amount_paise FROM ${await reportSource(database)} t
     JOIN accounts a ON a.id = t.account_id
     WHERE ${recordedIncome}
       AND substr(t.occurred_at, 1, 10) BETWEEN ? AND ?`,
    fromDate, toDate
  );
  const incomePaise = incomeRows.reduce((total, row) => accumulate(total, row.amount_paise), 0);

  const expenseRows = await database.getAllAsync<{
    category_id: string | null;
    category_name: string | null;
    amount_paise: number;
  }>(
    `SELECT t.category_id, c.name AS category_name, ${EXPENSE_AMOUNT_SQL} AS amount_paise
     FROM ${await reportSource(database)} t
     LEFT JOIN categories c ON c.id = t.category_id
     WHERE t.type = 'expense' AND substr(t.occurred_at, 1, 10) BETWEEN ? AND ?`,
    fromDate, toDate
  );
  const categoryTotals = new Map<string | null, { categoryName: string; amountPaise: number }>();
  let expensesPaise = 0;
  for (const row of expenseRows) {
    expensesPaise = accumulate(expensesPaise, row.amount_paise);
    const current = categoryTotals.get(row.category_id) ?? {
      categoryName: row.category_name ?? 'Uncategorized expense',
      amountPaise: 0,
    };
    current.amountPaise = accumulate(current.amountPaise, row.amount_paise);
    categoryTotals.set(row.category_id, current);
  }
  const netPaise = incomePaise - expensesPaise;
  if (!Number.isSafeInteger(netPaise)) throw new Error('Net cash flow exceeds supported integer paise.');
  return {
    incomePaise,
    expensesPaise,
    netPaise,
    expenseByCategory: Array.from(categoryTotals, ([categoryId, row]) => ({ categoryId, ...row }))
      .sort((a, b) => b.amountPaise - a.amountPaise),
  };
}

export async function getDashboardHighlights(
  database: SQLiteDatabase,
  today: string,
  throughDate: string
): Promise<DashboardHighlights> {
  if (!isDateOnly(today) || !isDateOnly(throughDate) || throughDate < today) {
    throw new Error('Enter a valid dashboard date range.');
  }
  await reportSource(database);
  const budgetRows = await database.getAllAsync<{ id: string; name: string }>(
    'SELECT id, name FROM budgets WHERE is_active = 1 ORDER BY created_at DESC'
  );
  const budgets: DashboardHighlights['budgets'] = [];
  for (const budget of budgetRows) {
    await advanceBudgetPeriodsThrough(database, budget.id, today);
    const period = await database.getFirstAsync<{ id: string }>(
      `SELECT id FROM budget_periods WHERE budget_id = ? AND status = 'active'
       ORDER BY period_start DESC LIMIT 1`, budget.id
    );
    if (!period) continue;
    const summary = await getBudgetPeriodSummary(database, period.id);
    if (summary) budgets.push({
      id: budget.id, name: budget.name, spentPaise: summary.overallSpentPaise,
      remainingPaise: summary.overallRemainingPaise,
      limitPaise: summary.overallLimitPaise + summary.overallRolloverInPaise,
    });
  }
  const commitments = await database.getAllAsync<DashboardHighlights['commitments'][number]>(
    `SELECT id, name, amount_paise AS amountPaise, next_due_date AS dueDate,
            commitment_type AS type
     FROM financial_commitments
     WHERE is_active = 1 AND next_due_date >= ? AND next_due_date <= ?
     ORDER BY next_due_date ASC LIMIT 5`,
    today, throughDate
  );
  const savingsGoals = await savingsHighlights(database);
  return { personal: await totals(database), budgets: budgets.slice(0, 5), commitments, savingsGoals };
}

export async function getLoanAnalyticsSummary(
  database: SQLiteDatabase
): Promise<LoanAnalyticsSummary> {
  const loans = await database.getAllAsync<{ configuration_json: string }>(
    `SELECT configuration_json FROM financial_commitments WHERE commitment_type = 'emi'`
  );
  let outstandingPrincipalPaise = 0;
  let incomplete = false;
  for (const row of loans) {
    let configuration: { loan?: { outstandingPrincipalPaise?: number } };
    try { configuration = JSON.parse(row.configuration_json || '{}'); }
    catch { incomplete = true; continue; }
    const outstanding = configuration?.loan?.outstandingPrincipalPaise;
    if (outstanding === undefined || !Number.isSafeInteger(outstanding) || outstanding < 0) {
      incomplete = true;
      continue;
    }
    outstandingPrincipalPaise = safeAdd(outstandingPrincipalPaise, outstanding);
  }
  const paidInterest = await database.getFirstAsync<{ amount_paise: number | null }>(
    `SELECT COALESCE((SELECT SUM(cp.interest_paid_paise)
                      FROM commitment_payments cp
                      JOIN financial_commitments fc ON fc.id = cp.commitment_id
                      WHERE fc.commitment_type = 'emi'), 0)
         + COALESCE((SELECT SUM(cpa.interest_paid_paise)
                     FROM commitment_payment_allocations cpa
                     JOIN commitment_payments cp ON cp.id = cpa.payment_id
                     JOIN financial_commitments fc ON fc.id = cp.commitment_id
                     WHERE fc.commitment_type = 'emi'), 0) AS amount_paise`
  );
  const interestPaidPaise = paidInterest?.amount_paise ?? 0;
  if (!Number.isSafeInteger(interestPaidPaise) || interestPaidPaise < 0) {
    throw new Error('Loan interest total exceeds supported integer paise.');
  }
  return { outstandingPrincipalPaise: incomplete ? null : outstandingPrincipalPaise, interestPaidPaise };
}
