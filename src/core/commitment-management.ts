import { statement } from './database/ownership';
import type { SQLiteDatabase } from 'expo-sqlite';

export async function setCommitmentActive(
  database: SQLiteDatabase,
  commitmentId: string,
  isActive: boolean
): Promise<void> {
  if (!commitmentId.trim()) {
    throw new Error('Commitment ID is required.');
  }

  const result = await statement(database,
    `UPDATE financial_commitments
     SET is_active = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    isActive ? 1 : 0,
    commitmentId
  );

  if (result.changes !== 1) {
    throw new Error('Commitment was not found.');
  }
}
