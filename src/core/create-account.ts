import { verifyPostedBalances } from './account-balances';
import { personalEnabled } from './report-source';
import { transaction, statement } from './database/ownership';
import type { SQLiteDatabase } from 'expo-sqlite';
import type { AccountBalance } from './account-balances';

// The original Accounts insert, kept separate from reporting and balance queries.
export async function createAccount(
  db: SQLiteDatabase,
  name: string,
  type: AccountBalance['type'],
  openingPaise: number
) {
  if (!name.trim() || !Number.isSafeInteger(openingPaise) || openingPaise < 0) {
    throw new Error('Invalid account name or opening amount.');
  }
  const insert = (tx:SQLiteDatabase) => statement(tx,
    'INSERT INTO accounts (id, name, type, opening_balance_paise) VALUES (?, ?, ?, ?)',
    `account_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    name.trim(), type, openingPaise
  );
  if (!personalEnabled(db)) { await insert(db); return; }
  await transaction(db, async tx => {
    await insert(tx);
    await verifyPostedBalances(tx);
  });
}
