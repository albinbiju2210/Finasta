import type { SQLiteDatabase } from 'expo-sqlite';
import { personalEnabled } from './report-source';

export const lockedSpending = 'This expense belongs to a closed budget. Its amount, category and date are locked.';

// Run within the write transaction. Check both sides of an edit. Personal
// operations use their own guarded posting-day attribution in SQLite.
export async function requireOpenSpending(db: SQLiteDatabase, day?: string, previousId?: string) {
  if (!personalEnabled(db)) return; // lightweight pre-v7 service adapters
  const match = await db.getFirstAsync(`
    SELECT 1 FROM budget_periods b WHERE b.status='closed' AND (
      substr(?,1,10) BETWEEN b.period_start AND b.period_end OR EXISTS (
        SELECT 1 FROM transactions t WHERE t.id=? AND t.type='expense'
        AND substr(t.occurred_at,1,10) BETWEEN b.period_start AND b.period_end
      )
    ) LIMIT 1`, day ?? null, previousId ?? null);
  if (match) throw new Error(lockedSpending);
}

export async function requireOpenAllocation(db: SQLiteDatabase, paymentId: string) {
  if (!personalEnabled(db)) return;
  const row = await db.getFirstAsync<{ transaction_id: string | null }>(
    'SELECT transaction_id FROM commitment_payments WHERE id=?', paymentId);
  if (row?.transaction_id) await requireOpenSpending(db, undefined, row.transaction_id);
}
