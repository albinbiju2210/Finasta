import { personalEnabled, reportSource, movementFields, movementJoin } from './report-source';
import type { SQLiteDatabase } from 'expo-sqlite';

export type AccountTransactionHistoryRow = {
  card_label?: string;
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

/** Include card cash legs. Ordinary transfers have a separate history. */
export async function getAccountTransactionHistory(
  database: SQLiteDatabase,
  accountId: string
): Promise<AccountTransactionHistoryRow[]> {
  if (!accountId.trim()) throw new Error('An account ID is required.');
  await reportSource(database);
  const history=await database.getAllAsync<AccountTransactionHistoryRow>(`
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
  if(personalEnabled(database)){
    const payments=await database.getAllAsync<AccountTransactionHistoryRow>(`
      SELECT 'card:'||e.id id, CASE WHEN e.cash_delta<0 THEN 'expense' ELSE 'income' END type,
        e.amount amount_paise, a.name||' · '||e.description description, e.day occurred_at,
        NULL category_name, 0 is_commitment_payment,'Card settlement · excluded from reports' card_label
      FROM card_effects e JOIN accounts a ON a.id=e.card WHERE e.cash_id=? AND e.cash_delta<>0`,accountId);
    history.push(...payments);
    history.sort((a,b)=>b.occurred_at.localeCompare(a.occurred_at));
  }
  return history;
}
