import { reportSource, movementFields, movementJoin } from './report-source';
import type { SQLiteDatabase } from 'expo-sqlite';

export type AccountTransactionHistoryRow = {
  personal_label?: string; principal?: number; interest?: number; interest_type?: 'income' | 'expense';
  agreement_id?: string; adjustment?: number;
  id: string;
  type: 'income' | 'expense';
  amount_paise: number;
  description: string;
  occurred_at: string;
  category_name: string | null;
  is_commitment_payment: number;
};

/** Read actual account transactions only; transfers remain in their own history. */
export async function getAccountTransactionHistory(
  database: SQLiteDatabase,
  accountId: string
): Promise<AccountTransactionHistoryRow[]> {
  if (!accountId.trim()) throw new Error('An account ID is required.');
  await reportSource(database);
  return database.getAllAsync<AccountTransactionHistoryRow>(`
    SELECT ${movementFields(database)} t.id, t.type, t.amount_paise, t.description, t.occurred_at,
      c.name AS category_name,
      EXISTS (
        SELECT 1 FROM commitment_payments cp
        WHERE cp.transaction_id = t.id
      ) AS is_commitment_payment
    FROM transactions t ${movementJoin(database)}
    LEFT JOIN categories c ON c.id = t.category_id
    WHERE t.account_id = ?
    ORDER BY t.occurred_at DESC, t.created_at DESC
  `, accountId);
}
