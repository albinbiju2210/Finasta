
import type { SQLiteDatabase } from 'expo-sqlite';

export async function initializeDatabase(
  database: SQLiteDatabase
): Promise<void> {
  // Enforce foreign-key relationships.
  await database.execAsync('PRAGMA foreign_keys = ON;');

  // Accounts
  await database.execAsync(`
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL
        CHECK (type IN ('cash', 'bank', 'wallet', 'credit')),
      currency TEXT NOT NULL DEFAULT 'INR',
      opening_balance_paise INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Categories
  await database.execAsync(`
    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL
        CHECK (type IN ('income', 'expense')),
      icon TEXT,
      is_default INTEGER NOT NULL DEFAULT 0
    );
  `);

  // Transactions
  await database.execAsync(`
    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY NOT NULL,
      account_id TEXT NOT NULL,
      category_id TEXT,
      type TEXT NOT NULL
        CHECK (type IN ('income', 'expense')),
      amount_paise INTEGER NOT NULL
        CHECK (amount_paise > 0),
      description TEXT NOT NULL,
      payment_method TEXT,
      occurred_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

      FOREIGN KEY (account_id)
        REFERENCES accounts(id),

      FOREIGN KEY (category_id)
        REFERENCES categories(id)
    );
  `);

  // Faster transaction history queries.
  await database.execAsync(`
    CREATE INDEX IF NOT EXISTS idx_transactions_date
    ON transactions(occurred_at);

    CREATE INDEX IF NOT EXISTS idx_transactions_account
    ON transactions(account_id);

    CREATE INDEX IF NOT EXISTS idx_transactions_category
    ON transactions(category_id);
  `);

  // Seed default categories only once.
  const categoryCount = await database.getFirstAsync<{ count: number }>(
    'SELECT COUNT(*) AS count FROM categories'
  );

  if (categoryCount?.count === 0) {
    const defaults = [
      ['cat_salary', 'Salary', 'income', '💰'],
      ['cat_freelance', 'Freelance', 'income', '💻'],
      ['cat_other_income', 'Other income', 'income', '＋'],
      ['cat_food', 'Food', 'expense', '🍔'],
      ['cat_transport', 'Transport', 'expense', '🚗'],
      ['cat_shopping', 'Shopping', 'expense', '🛍️'],
      ['cat_bills', 'Bills', 'expense', '⚡'],
      ['cat_health', 'Health', 'expense', '💊'],
      ['cat_entertainment', 'Entertainment', 'expense', '🎬'],
      ['cat_other_expense', 'Other expense', 'expense', '📦'],
    ];

    await database.withTransactionAsync(async () => {
      for (const [id, name, type, icon] of defaults) {
        await database.runAsync(
          `INSERT INTO categories (id, name, type, icon, is_default)
           VALUES (?, ?, ?, ?, 1)`,
          id,
          name,
          type,
          icon
        );
      }
    });
  }
}
