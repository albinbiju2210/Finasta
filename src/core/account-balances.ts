import { cardBooks } from './database/cards';
import { personalEnabled } from './report-source';
import type { SQLiteDatabase } from 'expo-sqlite';

export type AccountBalance = {
  id: string;
  name: string;
  type: 'cash' | 'bank' | 'wallet' | 'credit';
  opening_balance_paise: number;
  current_balance_paise: number | null;
  liability_paise?: number | null;
  archived_at: string | null;
};

/** Load cash, bank, and wallet balances including posted transfers; card liabilities stay separate. */
export async function getAccountBalances(
  database: SQLiteDatabase
): Promise<AccountBalance[]> {
  const enabled=personalEnabled(database);
  const balances=await database.getAllAsync<AccountBalance>(`
    SELECT
      a.id,
      a.name,
      a.type,
      a.opening_balance_paise,
      a.archived_at,
      CASE
        WHEN a.type IN ('cash', 'bank', 'wallet') THEN
          a.opening_balance_paise + COALESCE(t.net_paise, 0)
            + COALESCE(x.net_paise, 0)
            ${enabled ? ' + coalesce((SELECT sum(cash_delta) FROM card_effects WHERE cash_id=a.id),0)' : ''}
        ELSE NULL
      END AS current_balance_paise
    FROM accounts a
    LEFT JOIN (
      SELECT
        account_id,
        SUM(
          CASE
            WHEN type = 'income' THEN amount_paise
            ELSE -amount_paise
          END
        ) AS net_paise
      FROM transactions
      GROUP BY account_id
    ) t ON t.account_id = a.id
    LEFT JOIN (
      SELECT account_id, SUM(net_paise) AS net_paise
      FROM (
        SELECT source_account_id AS account_id, -amount_paise AS net_paise
        FROM account_transfers WHERE status = 'posted'
        UNION ALL
        SELECT destination_account_id AS account_id, amount_paise AS net_paise
        FROM account_transfers WHERE status = 'posted'
      ) transfer_entries
      GROUP BY account_id
    ) x ON x.account_id = a.id
    ORDER BY a.created_at DESC
  `);
  if(enabled) {
    const books=await cardBooks(database);
    for(const row of balances) if(row.type==='credit' && books.has(row.id)) row.liability_paise=books.get(row.id)!.balance;
  }
  return balances;
}

export function getAvailableBalancePaise(
  accounts: AccountBalance[]
): number {
  let total = 0;

  for (const account of accounts) {
    const balance = account.current_balance_paise;
    if (balance === null) continue;

    if (!Number.isSafeInteger(balance)) {
      throw new Error(`Account ${account.id} has an invalid balance.`);
    }

    total += balance;
    if (!Number.isSafeInteger(total)) {
      throw new Error('Available balance exceeds the supported amount.');
    }
  }

  return total;
}

/** Check inside the caller's transaction, before a movement can commit. */
export async function verifyPostedBalances(db: SQLiteDatabase) {
  if (!personalEnabled(db)) return;
  try {
    getAvailableBalancePaise(await getAccountBalances(db));
  } catch (error) {
    if (error instanceof RangeError || (error instanceof Error && /integer overflow/i.test(error.message))) {
      throw new Error('Account balance exceeds supported integer paise.');
    }
    throw error;
  }
}
