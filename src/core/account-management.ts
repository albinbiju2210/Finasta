import { statement } from './database/ownership';
import type { SQLiteDatabase } from 'expo-sqlite';

export type ActiveAccountOption = {
  id: string;
  name: string;
  type: 'cash' | 'bank' | 'wallet' | 'credit';
};

/** The shared selector query intentionally omits archived accounts. */
export async function getActiveAccounts(
  database: SQLiteDatabase
): Promise<ActiveAccountOption[]> {
  return database.getAllAsync<ActiveAccountOption>(`
    SELECT id, name, type FROM accounts
    WHERE archived_at IS NULL
    ORDER BY created_at DESC
  `);
}

export async function renameAccount(
  database: SQLiteDatabase,
  accountId: string,
  name: string
): Promise<void> {
  const trimmedName = name.trim();
  if (!accountId.trim() || !trimmedName) {
    throw new Error('Enter an account name.');
  }

  const result = await statement(database,
    `UPDATE accounts
     SET name = ?
     WHERE id = ?`,
    trimmedName,
    accountId
  );

  if (result.changes !== 1) {
    throw new Error('Account was not found.');
  }
}

export async function archiveAccount(
  database: SQLiteDatabase,
  accountId: string
): Promise<void> {
  if (!accountId.trim()) throw new Error('Account ID is required.');
  await database.withTransactionAsync(async () => {
    const account = await database.getFirstAsync<{ id: string; archived_at: string | null }>(
      'SELECT id, archived_at FROM accounts WHERE id = ?', accountId
    );
    if (!account || account.archived_at !== null) {
      throw new Error('Active account was not found.');
    }
    const result = await database.runAsync(
      `UPDATE accounts SET archived_at = CURRENT_TIMESTAMP
       WHERE id = ? AND archived_at IS NULL`,
      accountId
    );
    if (result.changes !== 1) throw new Error('Active account was not found.');
    const updated = await database.getFirstAsync<{ archived_at: string }>(
      'SELECT archived_at FROM accounts WHERE id = ?', accountId
    );
    await writeArchiveHistory(database, accountId, null, updated?.archived_at ?? null, 'Account archived');
  });
}

export async function unarchiveAccount(
  database: SQLiteDatabase,
  accountId: string
): Promise<void> {
  if (!accountId.trim()) throw new Error('Account ID is required.');
  await database.withTransactionAsync(async () => {
    const account = await database.getFirstAsync<{ id: string; archived_at: string | null }>(
      'SELECT id, archived_at FROM accounts WHERE id = ?', accountId
    );
    if (!account || account.archived_at === null) {
      throw new Error('Archived account was not found.');
    }
    const result = await database.runAsync(
      `UPDATE accounts SET archived_at = NULL
       WHERE id = ? AND archived_at IS NOT NULL`,
      accountId
    );
    if (result.changes !== 1) throw new Error('Archived account was not found.');
    await writeArchiveHistory(database, accountId, account.archived_at, null, 'Account unarchived');
  });
}

async function writeArchiveHistory(
  database: SQLiteDatabase,
  accountId: string,
  previousArchivedAt: string | null,
  nextArchivedAt: string | null,
  reason: string
): Promise<void> {
  const id = `change_account_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  await database.runAsync(
    `INSERT INTO change_logs (
      id, entity_type, entity_id, action, old_values_json,
      new_values_json, change_reason, source
    ) VALUES (?, 'account', ?, 'updated', ?, ?, ?, 'app')`,
    id,
    accountId,
    JSON.stringify({ archived_at: previousArchivedAt }),
    JSON.stringify({ archived_at: nextArchivedAt }),
    reason
  );
}
