import type { SQLiteDatabase } from 'expo-sqlite';

export type UpdateTransactionInput = {
  transactionId: string;
  accountId: string;
  categoryId: string;
  type: 'income' | 'expense';
  amountPaise: number;
  description: string;
  occurredAt: string;
};

/**
 * Keep a linked commitment payment's paid date in sync with its transaction.
 * The trigger in the database continues to validate linked type and amount.
 */
export async function updateTransaction(
  database: SQLiteDatabase,
  input: UpdateTransactionInput
): Promise<void> {
  await database.withTransactionAsync(async () => {
    const targetAccount = await database.getFirstAsync<{
      id: string;
      archived_at: string | null;
    }>(
      'SELECT id, archived_at FROM accounts WHERE id = ?',
      input.accountId
    );
    if (!targetAccount) throw new Error('Selected account was not found.');
    if (targetAccount.archived_at !== null) {
      const existing = await database.getFirstAsync<{ account_id: string }>(
        'SELECT account_id FROM transactions WHERE id = ?', input.transactionId
      );
      if (existing?.account_id !== input.accountId) {
        throw new Error('Unarchive an account before moving a transaction to it.');
      }
    }

    await database.runAsync(
      `UPDATE transactions
       SET account_id = ?,
           category_id = ?,
           type = ?,
           amount_paise = ?,
           description = ?,
           occurred_at = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      input.accountId,
      input.categoryId,
      input.type,
      input.amountPaise,
      input.description,
      input.occurredAt,
      input.transactionId
    );

    await database.runAsync(
      `UPDATE commitment_payments
       SET paid_at = ?
       WHERE transaction_id = ?`,
      input.occurredAt,
      input.transactionId
    );
  });
}
