import { verifyPostedBalances } from './account-balances';
import type { SQLiteDatabase } from 'expo-sqlite';

export type AccountTransferInput = {
  sourceAccountId: string;
  destinationAccountId: string;
  amountPaise: number;
  occurredAt: string;
  description: string;
  notes?: string;
};

export type AccountTransfer = {
  id: string;
  source_account_id: string;
  destination_account_id: string;
  source_account_name: string;
  destination_account_name: string;
  amount_paise: number;
  occurred_at: string;
  description: string;
  notes: string | null;
  status: 'posted' | 'voided';
  supersedes_transfer_id: string | null;
  superseded_by_transfer_id: string | null;
  voided_at: string | null;
};

type AccountRow = { id: string; type: string; archived_at: string | null };

function validateInput(input: AccountTransferInput): AccountTransferInput {
  const description = input.description.trim();
  if (!input.sourceAccountId || !input.destinationAccountId) {
    throw new Error('Select both accounts.');
  }
  if (input.sourceAccountId === input.destinationAccountId) {
    throw new Error('Choose two different accounts.');
  }
  if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) {
    throw new Error('Enter a valid transfer amount.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.occurredAt)) {
    throw new Error('Enter a valid transfer date.');
  }
  const [year, month, day] = input.occurredAt.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new Error('Enter a valid transfer date.');
  }
  if (!description) throw new Error('Enter a description.');
  return { ...input, description, notes: input.notes?.trim() || undefined };
}

function createId(): string {
  return `transfer_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

async function ensureTransferAccounts(
  database: SQLiteDatabase,
  input: AccountTransferInput
): Promise<void> {
  const accounts = await database.getAllAsync<AccountRow>(
    `SELECT id, type, archived_at FROM accounts WHERE id IN (?, ?)`,
    input.sourceAccountId,
    input.destinationAccountId
  );
  if (accounts.length !== 2) throw new Error('One of the selected accounts no longer exists.');
  if (accounts.some((account) => account.type === 'credit')) {
    throw new Error('Credit accounts cannot be used for transfers.');
  }
  if (accounts.some((account) => account.archived_at !== null)) {
    throw new Error('Unarchive an account before creating a transfer.');
  }
}

export async function createAccountTransfer(
  database: SQLiteDatabase,
  rawInput: AccountTransferInput
): Promise<string> {
  const input = validateInput(rawInput);
  const id = createId();
  await database.withTransactionAsync(async () => {
    await ensureTransferAccounts(database, input);
    await database.runAsync(
      `INSERT INTO account_transfers (
        id, source_account_id, destination_account_id, amount_paise,
        occurred_at, description, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      id,
      input.sourceAccountId,
      input.destinationAccountId,
      input.amountPaise,
      input.occurredAt,
      input.description,
      input.notes ?? null
    );
    await verifyPostedBalances(database);
  });
  return id;
}

export async function replaceAccountTransfer(
  database: SQLiteDatabase,
  transferId: string,
  rawInput: AccountTransferInput
): Promise<string> {
  const input = validateInput(rawInput);
  const replacementId = createId();
  await database.withTransactionAsync(async () => {
    const current = await database.getFirstAsync<{ status: string }>(
      'SELECT status FROM account_transfers WHERE id = ?', transferId
    );
    if (!current || current.status !== 'posted') throw new Error('This transfer is no longer editable.');
    await ensureTransferAccounts(database, input);
    const voidResult = await database.runAsync(
      `UPDATE account_transfers SET status = 'voided', voided_at = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND status = 'posted'`,
      new Date().toISOString(),
      transferId
    );
    if (voidResult.changes !== 1) throw new Error('This transfer changed before it could be edited.');
    await database.runAsync(
      `INSERT INTO account_transfers (
        id, source_account_id, destination_account_id, amount_paise,
        occurred_at, description, notes, supersedes_transfer_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      replacementId,
      input.sourceAccountId,
      input.destinationAccountId,
      input.amountPaise,
      input.occurredAt,
      input.description,
      input.notes ?? null,
      transferId
    );
    await verifyPostedBalances(database);
  });
  return replacementId;
}

export async function voidAccountTransfer(
  database: SQLiteDatabase,
  transferId: string
): Promise<void> {
  await database.withTransactionAsync(async () => {
    const result = await database.runAsync(
      `UPDATE account_transfers SET status = 'voided', voided_at = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND status = 'posted'`,
      new Date().toISOString(),
      transferId
    );
    if (result.changes !== 1) throw new Error('This transfer is no longer active.');
    await verifyPostedBalances(database);
  });
}

export async function getAccountTransfers(
  database: SQLiteDatabase
): Promise<AccountTransfer[]> {
  return database.getAllAsync<AccountTransfer>(`
    SELECT t.id, t.source_account_id, t.destination_account_id,
      source.name AS source_account_name,
      destination.name AS destination_account_name,
      t.amount_paise, t.occurred_at, t.description, t.notes, t.status,
      t.supersedes_transfer_id, t.voided_at,
      replacement.id AS superseded_by_transfer_id
    FROM account_transfers t
    JOIN accounts source ON source.id = t.source_account_id
    JOIN accounts destination ON destination.id = t.destination_account_id
    LEFT JOIN account_transfers replacement
      ON replacement.supersedes_transfer_id = t.id
    ORDER BY t.occurred_at DESC, t.id DESC
  `);
}

export async function getAccountTransferHistory(
  database: SQLiteDatabase,
  accountId: string
): Promise<AccountTransfer[]> {
  if (!accountId.trim()) throw new Error('An account ID is required.');
  return database.getAllAsync<AccountTransfer>(`
    SELECT t.id, t.source_account_id, t.destination_account_id,
      source.name AS source_account_name,
      destination.name AS destination_account_name,
      t.amount_paise, t.occurred_at, t.description, t.notes, t.status,
      t.supersedes_transfer_id, t.voided_at,
      replacement.id AS superseded_by_transfer_id
    FROM account_transfers t
    JOIN accounts source ON source.id = t.source_account_id
    JOIN accounts destination ON destination.id = t.destination_account_id
    LEFT JOIN account_transfers replacement
      ON replacement.supersedes_transfer_id = t.id
    WHERE t.source_account_id = ? OR t.destination_account_id = ?
    ORDER BY t.occurred_at DESC, t.id DESC
  `, accountId, accountId);
}

export async function getAccountTransfer(
  database: SQLiteDatabase,
  transferId: string
): Promise<AccountTransfer | null> {
  if (!transferId.trim()) throw new Error('A transfer ID is required.');
  return database.getFirstAsync<AccountTransfer>(`
    SELECT t.id, t.source_account_id, t.destination_account_id,
      source.name AS source_account_name,
      destination.name AS destination_account_name,
      t.amount_paise, t.occurred_at, t.description, t.notes, t.status,
      t.supersedes_transfer_id, t.voided_at,
      replacement.id AS superseded_by_transfer_id
    FROM account_transfers t
    JOIN accounts source ON source.id = t.source_account_id
    JOIN accounts destination ON destination.id = t.destination_account_id
    LEFT JOIN account_transfers replacement
      ON replacement.supersedes_transfer_id = t.id
    WHERE t.id = ?
  `, transferId);
}
