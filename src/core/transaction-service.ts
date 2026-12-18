import { personalEnabled } from './report-source';
import { checkEntry, recordEntry } from './journal';
import { verifyPostedBalances } from './account-balances';
import { requireOpenSpending } from './closed-spending';
import type { SQLiteDatabase } from 'expo-sqlite';

export type UpdateTransactionInput = {
  transactionId: string; paymentMethod?:string; notes?:string; reason?:string; revision?:string|null;
  accountId: string;
  categoryId: string;
  type: 'income' | 'expense';
  amountPaise: number;
  description: string;
  occurredAt: string;
};
export type CreateTransactionInput = Omit<UpdateTransactionInput, 'transactionId'>;

function isValidDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validateFields(input: CreateTransactionInput): CreateTransactionInput {
  if (!input.accountId.trim()) throw new Error('Select an account.');
  if (!input.categoryId.trim()) throw new Error('Select a category.');
  if (input.type !== 'income' && input.type !== 'expense') {
    throw new Error('Select a valid transaction type.');
  }
  if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) {
    throw new Error('Enter a valid transaction amount.');
  }
  const day = input.occurredAt.slice(0, 10);
  const validDateOnly = input.occurredAt === day && isValidDay(day);
  const validTimestamp = input.occurredAt.startsWith(`${day}T`) && isValidDay(day) &&
    !Number.isNaN(new Date(input.occurredAt).getTime());
  if (!validDateOnly && !validTimestamp) {
    throw new Error('Enter a valid transaction date.');
  }
  const description = input.description.trim();
  if (!description) throw new Error('Enter a transaction description.');
  return { ...input, description };
}

function validateUpdateInput(input: UpdateTransactionInput): UpdateTransactionInput {
  if (!input.transactionId.trim()) throw new Error('Transaction ID is required.');
  return { ...validateFields(input), transactionId: input.transactionId };
}

async function createTransactionId(database: SQLiteDatabase): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const id = `txn_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
    const existing = await database.getFirstAsync<{ id: string }>(
      'SELECT id FROM transactions WHERE id = ?',
      id
    );
    if (!existing) return id;
  }
  throw new Error('Could not create a unique transaction ID.');
}

export async function createTransaction(
  database: SQLiteDatabase,
  rawInput: CreateTransactionInput
): Promise<string> {
  const input = validateFields(rawInput);
  let id = '';
  await database.withTransactionAsync(async () => {
    const account = await database.getFirstAsync<{ id: string }>(
      'SELECT id FROM accounts WHERE id = ? AND archived_at IS NULL',
      input.accountId
    );
    if (!account) throw new Error('Selected account was not found or is archived.');
    const category = await database.getFirstAsync<{ id: string }>(
      'SELECT id FROM categories WHERE id = ? AND type = ?',
      input.categoryId,
      input.type
    );
    if (!category) throw new Error('Select a category matching the transaction type.');
    if (input.type === 'expense') await requireOpenSpending(database, input.occurredAt);
    id = await createTransactionId(database);
    const result = await database.runAsync(
      `INSERT INTO transactions
         (id, account_id, category_id, type, amount_paise, description, occurred_at${personalEnabled(database)?", payment_method":""})
       VALUES (?, ?, ?, ?, ?, ?, ?${personalEnabled(database)?", ?":""})`,
      id,
      input.accountId,
      input.categoryId,
      input.type,
      input.amountPaise,
      input.description,
      input.occurredAt, ...(personalEnabled(database)?[input.paymentMethod||null]:[])
    );
    if (result.changes !== 1) throw new Error('Transaction was not created.');
    if(personalEnabled(database)) await recordEntry(database,id,input.paymentMethod,input.notes);
    await verifyPostedBalances(database);
  });
  return id;
}

/**
 * Keep a linked commitment payment's paid date in sync with its transaction.
 * The trigger in the database continues to validate linked type and amount.
 */
export async function updateTransaction(
  database: SQLiteDatabase,
  rawInput: UpdateTransactionInput
): Promise<void> {
  const input = validateUpdateInput(rawInput);
  await database.withTransactionAsync(async () => {
    const old=personalEnabled(database)?await checkEntry(database,input.transactionId,input.revision):undefined;
    const existingTransaction = await database.getFirstAsync<{
      account_id: string; loan_start: string | null; occurred_at: string;
    }>(
      `SELECT t.account_id, t.occurred_at, f.start_date AS loan_start FROM transactions t
       LEFT JOIN commitment_payments p ON p.transaction_id = t.id
       LEFT JOIN financial_commitments f ON f.id = p.commitment_id AND f.commitment_type = 'emi'
       WHERE t.id = ?`,
      input.transactionId
    );
    if (!existingTransaction) throw new Error('Transaction was not found.');
    if (existingTransaction.loan_start && existingTransaction.occurred_at !== input.occurredAt &&
        input.occurredAt.slice(0, 10) < existingTransaction.loan_start) {
      throw new Error('Payment date cannot be before the loan start date.');
    }

    await requireOpenSpending(database, input.type === 'expense' ? input.occurredAt : undefined, input.transactionId);
    const targetAccount = await database.getFirstAsync<{
      id: string;
      archived_at: string | null;
    }>(
      'SELECT id, archived_at FROM accounts WHERE id = ?',
      input.accountId
    );
    if (!targetAccount) throw new Error('Selected account was not found.');
    const category = await database.getFirstAsync<{ id: string }>(
      'SELECT id FROM categories WHERE id = ? AND type = ?',
      input.categoryId,
      input.type
    );
    if (!category) throw new Error('Select a category matching the transaction type.');
    if (targetAccount.archived_at !== null) {
      if (existingTransaction.account_id !== input.accountId) {
        throw new Error('Unarchive an account before moving a transaction to it.');
      }
    }

    const result = await database.runAsync(
      `UPDATE transactions
       SET account_id = ?,
           category_id = ?,
           type = ?,
           amount_paise = ?,
           description = ?,
           occurred_at = ?,
           ${old?"payment_method = ?,":""}
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      input.accountId,
      input.categoryId,
      input.type,
      input.amountPaise,
      input.description,
      input.occurredAt,
      ...(old?[input.paymentMethod===undefined?old.payment_method:input.paymentMethod||null]:[]),
      input.transactionId
    );
    if (result.changes !== 1) throw new Error('Transaction was not found.');
    if(old) await recordEntry(database,input.transactionId,input.paymentMethod,input.notes,old,input.reason);
    await verifyPostedBalances(database);

    await database.runAsync(
      `UPDATE commitment_payments
       SET paid_at = ?
       WHERE transaction_id = ?`,
      input.occurredAt,
      input.transactionId
    );
  });
}
