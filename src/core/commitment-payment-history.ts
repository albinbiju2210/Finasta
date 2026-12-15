import type { SQLiteDatabase } from 'expo-sqlite';

export type CommitmentPaymentHistoryRow = {
  id: string;
  amount_paise: number;
  paid_at: string;
  due_date: string | null;
  notes: string | null;
  installment_number: number | null;
  interest_paid_paise: number;
  principal_paid_paise: number;
  unapplied_paise: number;
  manually_allocated_paise: number;
};

export async function listCommitmentPaymentHistory(
  database: SQLiteDatabase,
  commitmentId: string
): Promise<CommitmentPaymentHistoryRow[]> {
  if (!commitmentId.trim()) throw new Error('Commitment ID is required.');

  return database.getAllAsync<CommitmentPaymentHistoryRow>(
    `SELECT p.id, p.amount_paise, p.paid_at, p.due_date, p.notes,
            p.installment_number, p.interest_paid_paise,
            p.principal_paid_paise, p.unapplied_paise,
            COALESCE((
              SELECT SUM(a.amount_paise)
              FROM commitment_payment_allocations a
              WHERE a.payment_id = p.id
            ), 0) AS manually_allocated_paise
     FROM commitment_payments p
     WHERE p.commitment_id = ?
     ORDER BY p.paid_at DESC, p.created_at DESC, p.id DESC`,
    commitmentId
  );
}
