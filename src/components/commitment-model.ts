import { validateEmiDates } from '../core/emi-dates';
import { statement } from '../core/database/ownership';
import type { SQLiteDatabase } from 'expo-sqlite';
import { getActiveAccounts } from '../core/account-management';
import { listCommitmentPaymentHistory } from '../core/commitment-payment-history';
import { setCommitmentActive } from '../core/commitment-management';
import { recordCommitmentPayment } from '../core/commitment-payments';
import { getLoanAnalyticsSummary } from '../core/financial-analytics';
import { calculateLoan, MAX_LOAN_TENURE_MONTHS } from '../core/loan-calculations';
import { allocationsMatch, generateLoanSchedule, reviewBalance, type LoanScheduleInput } from '../core/loan-schedule';
import { allocateLoanPayment } from '../core/loan-payment';
import { localDay, parseAmount, validDay } from './transaction-model';

export const kinds = {
  emi: 'EMI', rent: 'Rent', credit_card: 'Credit card', insurance: 'Insurance',
  subscription: 'Subscription', utility: 'Utility', other: 'Other',
};
export const cycles = {
  weekly: 'Weekly', monthly: 'Monthly', quarterly: 'Quarterly',
  yearly: 'Yearly', one_time: 'One time', custom: 'Custom',
};
type Loan = LoanScheduleInput & { outstandingPrincipalPaise: number };
type Row = {
  id: string; name: string; description: string | null; commitment_type: keyof typeof kinds;
  frequency: keyof typeof cycles; amount_paise: number; start_date: string; next_due_date: string | null;
  end_date: string | null; is_active: number; total_installments: number | null;
  remaining_installments: number | null; configuration_json: string; paid: number; payments: number;
};
type Manual = { payment_id: string; installment_number: number; principal_paid_paise: number; interest_paid_paise: number };

function sum(values: number[]) {
  return values.reduce((total, value) => {
    if (!Number.isSafeInteger(value) || !Number.isSafeInteger(total + value)) {
      throw new Error('Amount exceeds the supported range.');
    }
    return total + value;
  }, 0);
}

function describe(row: Row, today: string, through: string) {
  let config: { loan?: Loan; provider?: string } = {};
  let invalid = false;
  try {
    config = JSON.parse(row.configuration_json || '{}');
    if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error();
  } catch { invalid = true; config = {}; }
  const candidate = row.commitment_type === 'emi' ? config.loan : undefined;
  const loan = candidate && Number.isSafeInteger(candidate.outstandingPrincipalPaise) &&
    candidate.outstandingPrincipalPaise >= 0 ? candidate : undefined;
  const provider = typeof config.provider === 'string' ? config.provider : '';
  const closed = !!loan && row.remaining_installments === 0 && row.payments > 0;
  const needsReview = invalid || (!!candidate && !loan) || (closed && loan.outstandingPrincipalPaise !== 0);
  const completed = closed && !needsReview;
  const active = row.is_active === 1 && !closed;
  const due = row.next_due_date;
  const status = needsReview ? 'Needs review' : completed ? 'Completed' : !active ? 'Archived' : !due || !validDay(due) ? 'Active'
    : due < today ? 'Overdue' : due === today ? 'Due today' : due <= through ? 'Upcoming' : 'Active';
  const paidCount = row.total_installments !== null && row.remaining_installments !== null
    ? row.total_installments - row.remaining_installments : null;
  const progress = paidCount !== null && row.total_installments ? paidCount / row.total_installments : null;
  return { ...row, provider, loan, needsReview, completed, active, status, paidCount, progress };
}
export type Commitment = ReturnType<typeof describe>;

async function read(db: SQLiteDatabase, today: string, id?: string) {
  const end = new Date(today + 'T00:00:00Z');
  end.setUTCDate(end.getUTCDate() + 30);
  const through = end.toISOString().slice(0, 10);
  const rows = await db.getAllAsync<Row>(`
    SELECT f.*, COUNT(p.id) AS payments, COALESCE(SUM(p.amount_paise), 0) AS paid
    FROM financial_commitments f LEFT JOIN commitment_payments p ON f.id = p.commitment_id
    WHERE (? IS NULL OR f.id = ?) GROUP BY f.id
    ORDER BY f.next_due_date IS NULL, f.next_due_date, f.created_at DESC, f.id`, id ?? null, id ?? null);
  return rows.map(row => {
    sum([row.paid]); sum([row.amount_paise]);
    return describe(row, today, through);
  });
}

export async function dashboard(db: SQLiteDatabase, today = localDay()) {
  const rows = await read(db, today);
  const active = rows.filter(row => row.active);
  const archived = rows.filter(row => row.status === 'Archived');
  const completed = rows.filter(row => row.completed);
  const upcoming = active.filter(row => row.status === 'Upcoming' || row.status === 'Due today');
  const overdue = active.filter(row => row.status === 'Overdue');
  const monthly = sum(active.filter(row => row.commitment_type === 'emi' && row.frequency === 'monthly')
    .map(row => row.amount_paise));
  const analytics = await getLoanAnalyticsSummary(db);
  return { rows, active, completed, archived, upcoming, overdue, monthly, analytics,
    totalPaid: sum(rows.map(row => row.paid)) };
}

export type Draft = {
  name: string; provider: string; notes: string; kind: keyof typeof kinds; frequency: keyof typeof cycles;
  amount: string; start: string; due: string; end: string; tracked: boolean; principal: string;
  rate: string; months: string; method: 'flat' | 'reducing';
};

function requiredAmount(value: string) {
  const paise = parseAmount(value);
  if (paise === null) throw new Error('Enter a positive INR amount with up to two decimal places.');
  return paise;
}

export function prepare(draft: Draft) {
  const { kind, frequency, method } = draft;
  const name = draft.name.trim(), start = draft.start.trim(), due = draft.due.trim(), end = draft.end.trim();
  if (!name) throw new Error('Enter a commitment name.');
  const amount = requiredAmount(draft.amount);
  if (!validDay(start) || (due && !validDay(due)) || (end && !validDay(end))) {
    throw new Error('Use valid dates in YYYY-MM-DD format.');
  }
  if ((due && due < start) || (end && end < (due || start))) throw new Error('Check the order of start, due and end dates.');
  let loan: Loan | undefined;
  let calculated: number | undefined;
  if (kind === 'emi' && draft.tracked) {
    const principalPaise = requiredAmount(draft.principal);
    const annualInterestRate = Number(draft.rate);
    const tenureMonths = Number(draft.months);
    if (!/^\d+(?:\.\d+)?$/.test(draft.rate.trim()) || !Number.isFinite(annualInterestRate)) {
      throw new Error('Enter a non-negative annual interest rate. Use 0 for an interest-free loan.');
    }
    if (!/^\d+$/.test(draft.months.trim()) || !Number.isSafeInteger(tenureMonths) || tenureMonths < 1) {
      throw new Error('Enter a positive whole number of months.');
    }
    if (tenureMonths > MAX_LOAN_TENURE_MONTHS) {
      throw new Error(`Loan term cannot exceed ${MAX_LOAN_TENURE_MONTHS.toLocaleString('en-IN')} months.`);
    }
    loan = { principalPaise, outstandingPrincipalPaise: principalPaise, annualInterestRate, tenureMonths, interestMethod: method };
    const result = calculateLoan(loan);
    calculated = result.monthlyEmiPaise;
    if (!Number.isSafeInteger(calculated) || calculated <= 0 || !Number.isSafeInteger(result.totalPaymentPaise)) {
      throw new Error('These terms do not produce a usable EMI.');
    }
  }
  return { name, provider: draft.provider.trim(), notes: draft.notes.trim(), amount,
    start, due, end, frequency, kind, loan, calculated };
}

export async function createCommitment(db: SQLiteDatabase, draft: Draft) {
  const item = prepare(draft);
  const id = 'commitment-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10);
  await statement(db, `INSERT INTO financial_commitments
    (id, name, description, commitment_type, amount_paise, frequency, start_date, next_due_date,
     end_date, total_installments, remaining_installments, configuration_json, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    id, item.name, item.notes || null, item.kind, item.amount, item.frequency, item.start, item.due || null,
    item.end || null, item.loan?.tenureMonths ?? null, item.loan?.tenureMonths ?? null,
    JSON.stringify({ loan: item.loan, provider: item.provider || undefined }));
  return id;
}

export async function editCommitment(db: SQLiteDatabase, row: Commitment, fields: Pick<Draft, 'name' | 'provider' | 'notes'>) {
  if (!fields.name.trim()) throw new Error('Enter a commitment name.');
  const result = await statement(db, `UPDATE financial_commitments SET name=?, description=?,
    configuration_json=CASE WHEN ? = ? THEN configuration_json ELSE json_set(configuration_json, '$.provider', ?) END,
    updated_at=CURRENT_TIMESTAMP WHERE id=? AND configuration_json=? AND name=? AND description IS ?`,
    fields.name.trim(), fields.notes.trim() || null, fields.provider.trim(), row.provider, fields.provider.trim(),
    row.id, row.configuration_json, row.name, row.description);
  if (result.changes !== 1) throw new Error('The commitment changed. Reload and review it again.');
}

export async function toggleArchive(db: SQLiteDatabase, item: Commitment) {
  const [fresh] = await read(db, localDay(), item.id);
  if (!fresh || fresh.needsReview || fresh.completed || fresh.active !== item.active) throw new Error('Commitment changed or completed. Reload first.');
  await setCommitmentActive(db, item.id, !item.active);
}

export async function details(db: SQLiteDatabase, id: string) {
  const [item] = await read(db, localDay(), id);
  if (!item) throw new Error('Commitment not found.');
  const history = await listCommitmentPaymentHistory(db, id);
  const manual = await db.getAllAsync<Manual>(`SELECT a.payment_id, a.installment_number,
    a.interest_paid_paise, a.principal_paid_paise FROM commitment_payment_allocations a
    JOIN commitment_payments p ON p.id = a.payment_id WHERE p.commitment_id = ?`, id);
  const payments = history.map(p => ({
    ...p, allocated: manual.filter(a => a.payment_id === p.id),
    available: Math.max(0, p.unapplied_paise - p.manually_allocated_paise),
  }));
  const applied = new Map<number, { interest: number; principal: number }>();
  for (const row of [...history, ...manual]) {
    if (row.installment_number === null) continue;
    const previous = applied.get(row.installment_number);
    applied.set(row.installment_number, {
      interest: sum([previous?.interest ?? 0, row.interest_paid_paise]),
      principal: sum([previous?.principal ?? 0, row.principal_paid_paise]),
    });
  }
  const rows = item.loan ? generateLoanSchedule(item.loan) : [];
  const conflict = item.needsReview || (!!item.loan &&
    !allocationsMatch(rows, [...history, ...manual], item.loan.outstandingPrincipalPaise));
  const schedule = rows.map(row => {
    const { interest = 0, principal = 0 } = applied.get(row.installment) ?? {};
    const paid = sum([interest, principal]);
    const complete = interest >= row.interestPaise && principal >= row.principalPaidPaise;
    const due = history.find(p => p.installment_number === row.installment && p.due_date)?.due_date;
    return { ...row, interest, principal, paid, complete, due, remaining: Math.max(0, row.emiPaise - paid) };
  });
  const next = schedule.find(row => !row.complete);
  const open = schedule.filter(row => !row.complete).length;
  const latest=await db.getFirstAsync<{id:string}>(`SELECT p.id FROM commitment_payments p
    JOIN transactions t ON p.transaction_id=t.id JOIN accounts a ON t.account_id=a.id
    WHERE p.commitment_id=? AND a.type!='credit' AND
    p.rowid=(SELECT max(rowid) FROM commitment_payments WHERE commitment_id=?) AND
    EXISTS(SELECT 1 FROM change_logs WHERE entity_type='emi-state' AND entity_id=p.id)`,id,id);
  const undo=await db.getFirstAsync<{id:string;payment_id:string;amount_paise:number;principal_paid_paise:number}>(`
    SELECT a.* FROM commitment_payment_allocations a JOIN commitment_payments p ON a.payment_id=p.id
    WHERE p.commitment_id=? AND EXISTS(SELECT 1 FROM change_logs WHERE entity_type='allocation'
      AND entity_id=p.commitment_id AND json_extract(new_values_json,'$.allocationId')=a.id)
    ORDER BY a.rowid DESC LIMIT 1`,id);
  return { correctable:latest?.id,undo,item, payments, conflict, schedule, next, open, manualCount: manual.length,
    scheduled: sum(schedule.map(r => r.emiPaise)), scheduledInterest: sum(schedule.map(r => r.interestPaise)) };
}

export type Detail = Awaited<ReturnType<typeof details>>;

export async function paymentOptions(db: SQLiteDatabase, id: string) {
  const detail = await details(db, id);
  const accounts = await getActiveAccounts(db);
  const categories = await db.getAllAsync<{ id: string; name: string }>(
    "SELECT id, name FROM categories WHERE type = 'expense' ORDER BY name");
  return { detail, accounts, categories };
}

export function reviewPayment(data: Detail, input: {
  accountId: string; categoryId: string; amount: string; date: string; override: string; notes: string;
}) {
  const { item, next } = data;
  if (data.conflict) throw new Error(reviewBalance);
  if (!item.active || !next) throw new Error('No payable installment.');
  if (!input.accountId || !input.categoryId) throw new Error('Select an account and expense category.');
  if (!validDay(input.date) || (input.override && !validDay(input.override))) throw new Error('Enter valid dates in YYYY-MM-DD format.');
  validateEmiDates(item.start_date, input.date, item.next_due_date, input.override);
  const paymentAmountPaise = requiredAmount(input.amount);
  const split = allocateLoanPayment({ installment: next, paymentAmountPaise,
    alreadyPaidInterestPaise: next.interest, alreadyPaidPrincipalPaise: next.principal });
  const advances = paymentAmountPaise >= next.remaining && data.open > 1 && item.frequency !== 'one_time';
  if (advances && item.frequency === 'custom' && !input.override) throw new Error('Enter the next custom due date.');
  if (!advances && input.override) throw new Error('Clear the override. This payment cannot advance the due date.');
  const request = {
    commitmentId: item.id, accountId: input.accountId, categoryId: input.categoryId, paymentAmountPaise,
    paidAt: input.date + 'T12:00:00', dueDate: item.next_due_date ?? undefined,
    nextDueDate: input.override || undefined, notes: input.notes,
    reviewed: {
      paymentCount: data.payments.length, allocationCount: data.manualCount,
      installment: next.installment, configuration: item.configuration_json, due: item.next_due_date,
      principal: split.principalPaidPaise, interest: split.interestPaidPaise, unapplied: split.unappliedPaise,
    },
  };
  return { ...split, request, save: (db: SQLiteDatabase) => recordCommitmentPayment(db, request) };
}
