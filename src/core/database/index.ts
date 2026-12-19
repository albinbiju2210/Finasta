import { initializeOwned } from './ownership';
import { setState } from '../report-source';
import { cardDDL } from './cards';
import { validateLedger, applyPersonalMigration, checkKeys, diagnose, personalVersion } from './personal';
import { verifyBacking } from './integrity';
import { versions } from './legacy-schema';
import type { SQLiteDatabase } from 'expo-sqlite';

export const DATABASE_NAME = 'finasta.db';
export const CURRENT_SCHEMA_VERSION = 8;
const initializing = new WeakMap<SQLiteDatabase, Promise<void>>();

export function initializeDatabase(database: SQLiteDatabase): Promise<void> {
  const active = initializing.get(database);
  if (active) return active;
  const pending = initialize(database).finally(() => initializing.delete(database));
  initializing.set(database, pending);
  return pending;
}

async function initialize(database: SQLiteDatabase) {
  const file = database.databasePath?.split(/[\\/]/).pop();
  if (file !== undefined && file !== ':memory:' && file !== DATABASE_NAME) {
    throw new Error('Unexpected FINASTA database path. No migration attempted.');
  }
  return initializeOwned(database, async begin => {
    setState(database, 'starting');
    try {
      // SQLite ignores foreign_keys changes inside a transaction.
      await database.execAsync('PRAGMA foreign_keys = ON');
      await begin(async tx => {
        await checkKeys(tx);
        const version = await sourceVersion(tx);
        // Never reseed or repair an existing v6/v7 database before inspecting it.
        if (version < 6) await initializeLegacy(tx);
        if (version < personalVersion) await applyPersonalMigration(tx);
        if (version < 8) {
          await validateLedger(tx,7);
          await tx.execAsync(cardDDL);
          await tx.runAsync('INSERT INTO schema_migrations(version,name) VALUES (?,?)',8,versions[7]);
        }
        const result = await diagnose(tx);
        if (!result.ok) throw new Error(result.issue);
        await verifyBacking(database);
      });
      setState(database, CURRENT_SCHEMA_VERSION);
    } catch (error) {
      setState(database, 'failed');
      throw error;
    }
  });
}

async function sourceVersion(db: SQLiteDatabase) {
  const objects = await db.getAllAsync<{name: string; type: string}>(
    "SELECT name,type FROM sqlite_master WHERE name NOT GLOB 'sqlite_*' AND name!='android_metadata'");
  if (!objects.length) return 0;
  const tables = new Set(objects.filter(row => row.type === 'table').map(row => row.name));
  if (!tables.has('schema_migrations')) throw new Error('Unrecognized database without migration history.');
  const history = await db.getAllAsync<{version: number; name: string}>(
    'SELECT version,name FROM schema_migrations ORDER BY version');
  const version = history.at(-1)?.version;
  if (version && version > CURRENT_SCHEMA_VERSION) {
    throw new Error(`This database requires schema version ${version}. Update FINASTA before opening this data.`);
  }
  if (!version || history.some((row, i) => row.version !== i + 1 || row.name !== versions[i])) {
    throw new Error('Unexpected migration identity. Database left unchanged.');
  }
  if (version < 6 && ['accounts','transactions','categories','financial_commitments','commitment_payments']
    .some(table => !tables.has(table))) throw new Error('Incomplete legacy database.');
  return version;
}

// Called only for new installs or a recognized pre-v6 history, inside the same transaction.
async function initializeLegacy(database: SQLiteDatabase) {
  await database.execAsync(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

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

  // Budget definitions
  await database.execAsync(`
    CREATE TABLE IF NOT EXISTS budgets (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      description TEXT,

      period_type TEXT NOT NULL
        CHECK (period_type IN (
          'daily', 'weekly', 'monthly',
          'quarterly', 'yearly', 'custom'
        )),

      start_date TEXT NOT NULL,
      end_date TEXT,

      is_recurring INTEGER NOT NULL DEFAULT 1
        CHECK (is_recurring IN (0, 1)),

      rollover_mode TEXT NOT NULL DEFAULT 'none'
        CHECK (rollover_mode IN (
          'none', 'surplus', 'deficit', 'both'
        )),

      is_active INTEGER NOT NULL DEFAULT 1
        CHECK (is_active IN (0, 1)),

      configuration_json TEXT NOT NULL DEFAULT '{}',

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Budget allocations: overall, category and nested allocations
  await database.execAsync(`
    CREATE TABLE IF NOT EXISTS budget_allocations (
      id TEXT PRIMARY KEY NOT NULL,

      budget_id TEXT NOT NULL,
      parent_allocation_id TEXT,
      category_id TEXT,

      name TEXT NOT NULL,

      allocation_type TEXT NOT NULL
        CHECK (allocation_type IN (
          'overall', 'category', 'subcategory', 'custom'
        )),

      limit_paise INTEGER NOT NULL
        CHECK (limit_paise >= 0),

      priority INTEGER NOT NULL DEFAULT 0,
      configuration_json TEXT NOT NULL DEFAULT '{}',

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

      FOREIGN KEY (budget_id)
        REFERENCES budgets(id) ON DELETE CASCADE,

      FOREIGN KEY (parent_allocation_id)
        REFERENCES budget_allocations(id) ON DELETE CASCADE,

      FOREIGN KEY (category_id)
        REFERENCES categories(id) ON DELETE SET NULL
    );
  `);

  // Prevent allocations from referencing parents in another budget.
  await database.execAsync(`
    CREATE TRIGGER IF NOT EXISTS
      validate_budget_allocation_parent_insert
    BEFORE INSERT ON budget_allocations
    WHEN NEW.parent_allocation_id IS NOT NULL
    BEGIN
      SELECT CASE
        WHEN NOT EXISTS (
          SELECT 1
          FROM budget_allocations AS parent
          WHERE parent.id = NEW.parent_allocation_id
            AND parent.budget_id = NEW.budget_id
            AND parent.id != NEW.id
        )
        THEN RAISE(
          ABORT,
          'Parent allocation must belong to the same budget'
        )
      END;
    END;

    CREATE TRIGGER IF NOT EXISTS
      validate_budget_allocation_parent_update
    BEFORE UPDATE OF parent_allocation_id, budget_id
    ON budget_allocations
    WHEN NEW.parent_allocation_id IS NOT NULL
    BEGIN
      SELECT CASE
        WHEN NOT EXISTS (
          SELECT 1
          FROM budget_allocations AS parent
          WHERE parent.id = NEW.parent_allocation_id
            AND parent.budget_id = NEW.budget_id
            AND parent.id != NEW.id
        )
        THEN RAISE(
          ABORT,
          'Parent allocation must belong to the same budget'
        )
      END;
    END;
  `);

  // Individual budget periods
  await database.execAsync(`
    CREATE TABLE IF NOT EXISTS budget_periods (
      id TEXT PRIMARY KEY NOT NULL,

      budget_id TEXT NOT NULL,
      period_start TEXT NOT NULL,
      period_end TEXT NOT NULL,

      status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'closed')),

      rollover_in_paise INTEGER NOT NULL DEFAULT 0,

      configuration_snapshot_json TEXT NOT NULL DEFAULT '{}',

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

      FOREIGN KEY (budget_id)
        REFERENCES budgets(id) ON DELETE CASCADE,

      UNIQUE (budget_id, period_start)
    );
  `);

  // Allocation snapshots preserve historical budget limits
  await database.execAsync(`
    CREATE TABLE IF NOT EXISTS budget_period_allocations (
      id TEXT PRIMARY KEY NOT NULL,

      budget_period_id TEXT NOT NULL,
      allocation_id TEXT,

      allocation_name_snapshot TEXT NOT NULL,
      category_id_snapshot TEXT,

      limit_paise INTEGER NOT NULL,
      rollover_in_paise INTEGER NOT NULL DEFAULT 0,

      FOREIGN KEY (budget_period_id)
        REFERENCES budget_periods(id) ON DELETE CASCADE,

      FOREIGN KEY (allocation_id)
        REFERENCES budget_allocations(id) ON DELETE SET NULL
    );
  `);

  // Prevent negative historical budget allocation limits.
  await database.execAsync(`
    CREATE TRIGGER IF NOT EXISTS
      validate_period_allocation_limit_insert
    BEFORE INSERT ON budget_period_allocations
    WHEN NEW.limit_paise < 0
    BEGIN
      SELECT RAISE(ABORT, 'Budget allocation limit cannot be negative');
    END;

    CREATE TRIGGER IF NOT EXISTS
      validate_period_allocation_limit_update
    BEFORE UPDATE OF limit_paise ON budget_period_allocations
    WHEN NEW.limit_paise < 0
    BEGIN
      SELECT RAISE(ABORT, 'Budget allocation limit cannot be negative');
    END;
  `);

  // Indexes for budget lookups
  await database.execAsync(`
    CREATE INDEX IF NOT EXISTS idx_budgets_active
    ON budgets(is_active);

    CREATE INDEX IF NOT EXISTS idx_budget_allocations_budget
    ON budget_allocations(budget_id);

    CREATE INDEX IF NOT EXISTS idx_budget_allocations_category
    ON budget_allocations(category_id);

    CREATE INDEX IF NOT EXISTS idx_budget_periods_dates
    ON budget_periods(budget_id, period_start, period_end);

    CREATE INDEX IF NOT EXISTS idx_budget_period_allocations_period
    ON budget_period_allocations(budget_period_id);
  `);

  // Budget rules: configurable offline automation
  await database.execAsync(`
    CREATE TABLE IF NOT EXISTS budget_rules (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      description TEXT,

      trigger_type TEXT NOT NULL
        CHECK (trigger_type IN (
          'budget_percentage',
          'budget_exceeded',
          'transaction_created',
          'period_closed',
          'scheduled'
        )),

      conditions_json TEXT NOT NULL DEFAULT '{}',
      actions_json TEXT NOT NULL DEFAULT '[]',

      priority INTEGER NOT NULL DEFAULT 0,
      is_enabled INTEGER NOT NULL DEFAULT 1
        CHECK (is_enabled IN (0, 1)),

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Execution history: records evaluated budget rules
  await database.execAsync(`
    CREATE TABLE IF NOT EXISTS rule_execution_logs (
      id TEXT PRIMARY KEY NOT NULL,
      rule_id TEXT,
      trigger_type TEXT NOT NULL,
      execution_status TEXT NOT NULL
        CHECK (execution_status IN (
          'matched',
          'executed',
          'skipped',
          'failed'
        )),

      context_json TEXT NOT NULL DEFAULT '{}',
      result_json TEXT NOT NULL DEFAULT '{}',
      error_message TEXT,

      executed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

      FOREIGN KEY (rule_id)
        REFERENCES budget_rules(id) ON DELETE SET NULL
    );
  `);

  // Indexes for rule evaluation and execution history
  await database.execAsync(`
    CREATE INDEX IF NOT EXISTS idx_budget_rules_enabled
    ON budget_rules(is_enabled, priority);

    CREATE INDEX IF NOT EXISTS idx_budget_rules_trigger
    ON budget_rules(trigger_type);

    CREATE INDEX IF NOT EXISTS idx_rule_execution_logs_rule
    ON rule_execution_logs(rule_id);

    CREATE INDEX IF NOT EXISTS idx_rule_execution_logs_date
    ON rule_execution_logs(executed_at);
  `);

  // Financial commitments: recurring and scheduled obligations
  await database.execAsync(`
    CREATE TABLE IF NOT EXISTS financial_commitments (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      description TEXT,

      commitment_type TEXT NOT NULL
        CHECK (commitment_type IN (
          'emi',
          'rent',
          'credit_card',
          'insurance',
          'subscription',
          'utility',
          'other'
        )),

      amount_paise INTEGER NOT NULL
        CHECK (amount_paise > 0),

      frequency TEXT NOT NULL
        CHECK (frequency IN (
          'weekly',
          'monthly',
          'quarterly',
          'yearly',
          'one_time',
          'custom'
        )),

      start_date TEXT NOT NULL,
      next_due_date TEXT,
      end_date TEXT,

      total_installments INTEGER,
      remaining_installments INTEGER,

      is_active INTEGER NOT NULL DEFAULT 1
        CHECK (is_active IN (0, 1)),

      configuration_json TEXT NOT NULL DEFAULT '{}',

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Commitment payments: actual payments against obligations
  await database.execAsync(`
    CREATE TABLE IF NOT EXISTS commitment_payments (
      id TEXT PRIMARY KEY NOT NULL,
      commitment_id TEXT NOT NULL,

      transaction_id TEXT,
      amount_paise INTEGER NOT NULL
        CHECK (amount_paise > 0),

      paid_at TEXT NOT NULL,
      due_date TEXT,
      notes TEXT,

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

      FOREIGN KEY (commitment_id)
        REFERENCES financial_commitments(id) ON DELETE CASCADE,

      FOREIGN KEY (transaction_id)
        REFERENCES transactions(id) ON DELETE SET NULL
    );
  `);

  // Ensure linked commitment payments match their expense transactions.
  await database.execAsync(`
    CREATE TRIGGER IF NOT EXISTS
      validate_commitment_payment_insert
    BEFORE INSERT ON commitment_payments
    WHEN NEW.transaction_id IS NOT NULL
    BEGIN
      SELECT CASE
        WHEN NOT EXISTS (
          SELECT 1
          FROM transactions
          WHERE id = NEW.transaction_id
            AND type = 'expense'
            AND amount_paise = NEW.amount_paise
        )
        THEN RAISE(
          ABORT,
          'Commitment payment must match an expense transaction'
        )
      END;
    END;

    CREATE TRIGGER IF NOT EXISTS
      validate_commitment_payment_update
    BEFORE UPDATE OF transaction_id, amount_paise
    ON commitment_payments
    WHEN NEW.transaction_id IS NOT NULL
    BEGIN
      SELECT CASE
        WHEN NOT EXISTS (
          SELECT 1
          FROM transactions
          WHERE id = NEW.transaction_id
            AND type = 'expense'
            AND amount_paise = NEW.amount_paise
        )
        THEN RAISE(
          ABORT,
          'Commitment payment must match an expense transaction'
        )
      END;
    END;
  `);

  // Prevent linked commitment transactions from becoming invalid.
  await database.execAsync(`
    CREATE TRIGGER IF NOT EXISTS
      validate_linked_commitment_transaction_update
    BEFORE UPDATE OF type, amount_paise ON transactions
    WHEN EXISTS (
      SELECT 1
      FROM commitment_payments
      WHERE transaction_id = OLD.id
    )
    BEGIN
      SELECT CASE
        WHEN NEW.type != 'expense'
          OR EXISTS (
            SELECT 1
            FROM commitment_payments
            WHERE transaction_id = OLD.id
              AND amount_paise != NEW.amount_paise
          )
        THEN RAISE(
          ABORT,
          'Cannot invalidate a linked commitment payment'
        )
      END;
    END;
  `);

  await database.execAsync(`
    CREATE TRIGGER IF NOT EXISTS
      prevent_linked_commitment_transaction_delete
    BEFORE DELETE ON transactions
    WHEN EXISTS (
      SELECT 1
      FROM commitment_payments
      WHERE transaction_id = OLD.id
    )
    BEGIN
      SELECT RAISE(
        ABORT,
        'Cannot delete a transaction linked to a commitment payment'
      );
    END;
  `);

  // Commitment lookup indexes
  await database.execAsync(`
    CREATE INDEX IF NOT EXISTS idx_commitments_active_due
    ON financial_commitments(is_active, next_due_date);

    CREATE INDEX IF NOT EXISTS idx_commitments_type
    ON financial_commitments(commitment_type);

    CREATE INDEX IF NOT EXISTS idx_commitment_payments_commitment
    ON commitment_payments(commitment_id);

    CREATE INDEX IF NOT EXISTS idx_commitment_payments_date
    ON commitment_payments(paid_at);

    CREATE UNIQUE INDEX IF NOT EXISTS
      idx_commitment_payments_unique_transaction
    ON commitment_payments(transaction_id)
    WHERE transaction_id IS NOT NULL;
  `);

  // Income plans: expected sources of income
  await database.execAsync(`
    CREATE TABLE IF NOT EXISTS income_plans (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      description TEXT,

      income_type TEXT NOT NULL
        CHECK (income_type IN (
          'salary',
          'allowance',
          'delivery',
          'freelance',
          'business',
          'investment',
          'other'
        )),

      expected_amount_paise INTEGER NOT NULL
        CHECK (expected_amount_paise >= 0),

      frequency TEXT NOT NULL
        CHECK (frequency IN (
          'daily',
          'weekly',
          'monthly',
          'yearly',
          'irregular'
        )),

      start_date TEXT NOT NULL,
      end_date TEXT,

      is_active INTEGER NOT NULL DEFAULT 1
        CHECK (is_active IN (0, 1)),

      configuration_json TEXT NOT NULL DEFAULT '{}',

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Income targets: measurable earning goals
  await database.execAsync(`
    CREATE TABLE IF NOT EXISTS income_targets (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      description TEXT,

      target_amount_paise INTEGER NOT NULL
        CHECK (target_amount_paise > 0),

      period_type TEXT NOT NULL
        CHECK (period_type IN (
          'daily',
          'weekly',
          'monthly',
          'yearly',
          'custom'
        )),

      start_date TEXT NOT NULL,
      end_date TEXT,

      calculation_basis TEXT NOT NULL DEFAULT 'gross'
        CHECK (calculation_basis IN (
          'gross',
          'net'
        )),

      is_active INTEGER NOT NULL DEFAULT 1
        CHECK (is_active IN (0, 1)),

      configuration_json TEXT NOT NULL DEFAULT '{}',

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await database.execAsync(`
    CREATE INDEX IF NOT EXISTS idx_income_plans_active
    ON income_plans(is_active);

    CREATE INDEX IF NOT EXISTS idx_income_targets_active
    ON income_targets(is_active);

    CREATE INDEX IF NOT EXISTS idx_income_targets_dates
    ON income_targets(start_date, end_date);
  `);

  // Savings goals
  await database.execAsync(`
    CREATE TABLE IF NOT EXISTS savings_goals (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      description TEXT,

      target_amount_paise INTEGER NOT NULL
        CHECK (target_amount_paise > 0),

      target_date TEXT,
      start_date TEXT NOT NULL,

      status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN (
          'active',
          'paused',
          'completed',
          'cancelled'
        )),

      priority INTEGER NOT NULL DEFAULT 0,
      configuration_json TEXT NOT NULL DEFAULT '{}',

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Savings contributions
  await database.execAsync(`
    CREATE TABLE IF NOT EXISTS savings_contributions (
      id TEXT PRIMARY KEY NOT NULL,
      goal_id TEXT NOT NULL,

      account_id TEXT,
      transaction_id TEXT,

      amount_paise INTEGER NOT NULL
        CHECK (amount_paise > 0),

      contributed_at TEXT NOT NULL,
      notes TEXT,

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

      FOREIGN KEY (goal_id)
        REFERENCES savings_goals(id) ON DELETE CASCADE,

      FOREIGN KEY (account_id)
        REFERENCES accounts(id) ON DELETE SET NULL,

      FOREIGN KEY (transaction_id)
        REFERENCES transactions(id) ON DELETE SET NULL
    );
  `);

  await database.execAsync(`
    CREATE INDEX IF NOT EXISTS idx_savings_goals_status
    ON savings_goals(status);

    CREATE INDEX IF NOT EXISTS idx_savings_contributions_goal
    ON savings_contributions(goal_id);

    CREATE INDEX IF NOT EXISTS idx_savings_contributions_date
    ON savings_contributions(contributed_at);
  `);

  // General application settings
  await database.execAsync(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY NOT NULL,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Financial preferences
  await database.execAsync(`
    CREATE TABLE IF NOT EXISTS financial_preferences (
      id TEXT PRIMARY KEY NOT NULL DEFAULT 'default',

      currency TEXT NOT NULL DEFAULT 'INR',

      budget_control_mode TEXT NOT NULL DEFAULT 'all'
        CHECK (budget_control_mode IN (
          'simple',
          'advanced',
          'full',
          'all'
        )),

      automation_mode TEXT NOT NULL DEFAULT 'offline'
        CHECK (automation_mode IN (
          'offline',
          'cloud',
          'hybrid'
        )),

      week_start_day INTEGER NOT NULL DEFAULT 1
        CHECK (week_start_day BETWEEN 0 AND 6),

      configuration_json TEXT NOT NULL DEFAULT '{}',

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await database.execAsync(`
    CREATE INDEX IF NOT EXISTS idx_app_settings_updated
    ON app_settings(updated_at);

    CREATE INDEX IF NOT EXISTS idx_financial_preferences_updated
    ON financial_preferences(updated_at);
  `);

  // Change history and audit logs
  await database.execAsync(`
    CREATE TABLE IF NOT EXISTS change_logs (
      id TEXT PRIMARY KEY NOT NULL,

      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,

      action TEXT NOT NULL
        CHECK (action IN (
          'created',
          'updated',
          'deleted',
          'activated',
          'deactivated',
          'completed',
          'restored'
        )),

      old_values_json TEXT,
      new_values_json TEXT,

      change_reason TEXT,
      source TEXT NOT NULL DEFAULT 'app'
        CHECK (source IN (
          'app',
          'automation',
          'system',
          'sync'
        )),

      changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await database.execAsync(`
    CREATE INDEX IF NOT EXISTS idx_change_logs_entity
    ON change_logs(entity_type, entity_id);

    CREATE INDEX IF NOT EXISTS idx_change_logs_date
    ON change_logs(changed_at);

    CREATE INDEX IF NOT EXISTS idx_change_logs_action
    ON change_logs(action);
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

  // Record the current database schema baseline.
  await database.runAsync(
    `INSERT OR IGNORE INTO schema_migrations (version, name)
     VALUES (?, ?)`,
    1,
    'initial_finasta_schema'
  );

  // Migration 2: Store actual EMI payment allocations.
  const paymentMigration = await database.getFirstAsync<{ version: number }>(
    'SELECT version FROM schema_migrations WHERE version = 2'
  );

  if (!paymentMigration) {
    await database.withTransactionAsync(async () => {
      const columns = await database.getAllAsync<{ name: string }>(
        'PRAGMA table_info(commitment_payments)'
      );

      const columnNames = new Set(columns.map((column) => column.name));

      if (!columnNames.has('installment_number')) {
        await database.execAsync(`
          ALTER TABLE commitment_payments
          ADD COLUMN installment_number INTEGER
          CHECK (installment_number IS NULL OR installment_number > 0);
        `);
      }

      if (!columnNames.has('interest_paid_paise')) {
        await database.execAsync(`
          ALTER TABLE commitment_payments
          ADD COLUMN interest_paid_paise INTEGER NOT NULL DEFAULT 0
          CHECK (interest_paid_paise >= 0);
        `);
      }

      if (!columnNames.has('principal_paid_paise')) {
        await database.execAsync(`
          ALTER TABLE commitment_payments
          ADD COLUMN principal_paid_paise INTEGER NOT NULL DEFAULT 0
          CHECK (principal_paid_paise >= 0);
        `);
      }

      await database.runAsync(
        `INSERT INTO schema_migrations (version, name)
         VALUES (?, ?)`,
        2,
        'commitment_payment_allocations'
      );
    });
  }

  // Migration 3: Track unapplied portions of commitment payments.
  const unappliedMigration = await database.getFirstAsync<{ version: number }>(
    'SELECT version FROM schema_migrations WHERE version = 3'
  );

  if (!unappliedMigration) {
    await database.withTransactionAsync(async () => {
      const columns = await database.getAllAsync<{ name: string }>(
        'PRAGMA table_info(commitment_payments)'
      );

      const columnNames = new Set(columns.map((column) => column.name));

      if (!columnNames.has('unapplied_paise')) {
        await database.execAsync(`
          ALTER TABLE commitment_payments
          ADD COLUMN unapplied_paise INTEGER NOT NULL DEFAULT 0
          CHECK (unapplied_paise >= 0);
        `);
      }

      await database.runAsync(
        `INSERT INTO schema_migrations (version, name)
         VALUES (?, ?)`,
        3,
        'commitment_payment_unapplied_amount'
      );
    });
  }

  // Migration 4: Track manual allocations of unapplied payments.
  const manualAllocationMigration =
    await database.getFirstAsync<{ version: number }>(
      'SELECT version FROM schema_migrations WHERE version = 4'
    );

  if (!manualAllocationMigration) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(`
        CREATE TABLE IF NOT EXISTS commitment_payment_allocations (
          id TEXT PRIMARY KEY NOT NULL,
          payment_id TEXT NOT NULL,
          installment_number INTEGER NOT NULL
            CHECK (installment_number > 0),
          amount_paise INTEGER NOT NULL
            CHECK (amount_paise > 0),
          interest_paid_paise INTEGER NOT NULL DEFAULT 0
            CHECK (interest_paid_paise >= 0),
          principal_paid_paise INTEGER NOT NULL DEFAULT 0
            CHECK (principal_paid_paise >= 0),
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

          CHECK (
            amount_paise =
            interest_paid_paise + principal_paid_paise
          ),

          FOREIGN KEY (payment_id)
            REFERENCES commitment_payments(id)
            ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS
          idx_payment_allocations_payment
        ON commitment_payment_allocations(payment_id);

        CREATE INDEX IF NOT EXISTS
          idx_payment_allocations_installment
        ON commitment_payment_allocations(
          installment_number
        );
      `);

      await database.runAsync(
        `INSERT INTO schema_migrations (version, name)
         VALUES (?, ?)`,
        4,
        'manual_commitment_payment_allocations'
      );
    });
  }

  // Migration 5: Record transfers separately from income and expenses.
  const transferMigration = await database.getFirstAsync<{ version: number }>(
    'SELECT version FROM schema_migrations WHERE version = 5'
  );

  if (!transferMigration) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(`
        CREATE TABLE account_transfers (
          id TEXT PRIMARY KEY NOT NULL,
          source_account_id TEXT NOT NULL,
          destination_account_id TEXT NOT NULL,
          amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
          occurred_at TEXT NOT NULL,
          description TEXT NOT NULL,
          notes TEXT,
          status TEXT NOT NULL DEFAULT 'posted'
            CHECK (status IN ('posted', 'voided')),
          voided_at TEXT,
          supersedes_transfer_id TEXT UNIQUE,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CHECK (source_account_id <> destination_account_id),
          CHECK (
            (status = 'posted' AND voided_at IS NULL) OR
            (status = 'voided' AND voided_at IS NOT NULL)
          ),
          CHECK (supersedes_transfer_id IS NULL OR supersedes_transfer_id <> id),
          FOREIGN KEY (source_account_id) REFERENCES accounts(id) ON DELETE RESTRICT,
          FOREIGN KEY (destination_account_id) REFERENCES accounts(id) ON DELETE RESTRICT,
          FOREIGN KEY (supersedes_transfer_id) REFERENCES account_transfers(id) ON DELETE RESTRICT
        );

        CREATE INDEX idx_account_transfers_source_date
          ON account_transfers(source_account_id, occurred_at);
        CREATE INDEX idx_account_transfers_destination_date
          ON account_transfers(destination_account_id, occurred_at);
        CREATE INDEX idx_account_transfers_status_date
          ON account_transfers(status, occurred_at);

        CREATE TRIGGER account_transfers_credit_insert
        BEFORE INSERT ON account_transfers
        WHEN EXISTS (
          SELECT 1 FROM accounts
          WHERE id IN (NEW.source_account_id, NEW.destination_account_id)
            AND type = 'credit'
        )
        BEGIN
          SELECT RAISE(ABORT, 'Credit accounts cannot be used for transfers');
        END;

        CREATE TRIGGER account_transfers_credit_update
        BEFORE UPDATE OF source_account_id, destination_account_id
        ON account_transfers
        WHEN EXISTS (
          SELECT 1 FROM accounts
          WHERE id IN (NEW.source_account_id, NEW.destination_account_id)
            AND type = 'credit'
        )
        BEGIN
          SELECT RAISE(ABORT, 'Credit accounts cannot be used for transfers');
        END;

        CREATE TRIGGER accounts_prevent_credit_with_transfer
        BEFORE UPDATE OF type ON accounts
        WHEN NEW.type = 'credit' AND EXISTS (
          SELECT 1 FROM account_transfers
          WHERE source_account_id = OLD.id OR destination_account_id = OLD.id
        )
        BEGIN
          SELECT RAISE(ABORT, 'An account with transfer history cannot become credit');
        END;

        CREATE TRIGGER account_transfers_replacement_insert
        BEFORE INSERT ON account_transfers
        WHEN NEW.supersedes_transfer_id IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM account_transfers
          WHERE id = NEW.supersedes_transfer_id AND status = 'voided'
        )
        BEGIN
          SELECT RAISE(ABORT, 'A replacement requires a voided transfer');
        END;

        CREATE TRIGGER account_transfers_immutable_details
        BEFORE UPDATE OF source_account_id, destination_account_id, amount_paise,
          occurred_at, description, notes, supersedes_transfer_id
        ON account_transfers
        BEGIN
          SELECT RAISE(ABORT, 'Void and replace transfers instead of editing history');
        END;

        CREATE TRIGGER account_transfers_void_once
        BEFORE UPDATE OF status, voided_at ON account_transfers
        WHEN OLD.status <> 'posted' OR NEW.status <> 'voided' OR NEW.voided_at IS NULL
        BEGIN
          SELECT RAISE(ABORT, 'A posted transfer can only be voided once');
        END;

        CREATE TRIGGER account_transfers_no_delete
        BEFORE DELETE ON account_transfers
        BEGIN
          SELECT RAISE(ABORT, 'Void transfers instead of deleting history');
        END;
      `);

      await database.runAsync(
        `INSERT INTO schema_migrations (version, name)
         VALUES (?, ?)`,
        5,
        'account_transfers'
      );
    });
  }

  // Migration 6: Archive accounts without unlinking financial history.
  const accountArchiveMigration = await database.getFirstAsync<{ version: number }>(
    'SELECT version FROM schema_migrations WHERE version = 6'
  );

  if (!accountArchiveMigration) {
    await database.withTransactionAsync(async () => {
      const accountColumns = await database.getAllAsync<{ name: string }>(
        'PRAGMA table_info(accounts)'
      );
      if (!accountColumns.some((column) => column.name === 'archived_at')) {
        await database.execAsync('ALTER TABLE accounts ADD COLUMN archived_at TEXT');
      }

      await database.execAsync(`
        CREATE INDEX IF NOT EXISTS idx_accounts_archived
          ON accounts(archived_at) WHERE archived_at IS NOT NULL;

        CREATE TRIGGER transactions_reject_archived_account_insert
        BEFORE INSERT ON transactions
        WHEN EXISTS (
          SELECT 1 FROM accounts
          WHERE id = NEW.account_id AND archived_at IS NOT NULL
        )
        BEGIN
          SELECT RAISE(ABORT, 'Archived accounts cannot receive new transactions');
        END;

        CREATE TRIGGER transactions_reject_archived_account_update
        BEFORE UPDATE OF account_id ON transactions
        WHEN NEW.account_id <> OLD.account_id AND EXISTS (
          SELECT 1 FROM accounts
          WHERE id = NEW.account_id AND archived_at IS NOT NULL
        )
        BEGIN
          SELECT RAISE(ABORT, 'Transactions cannot be moved to archived accounts');
        END;

        CREATE TRIGGER transfers_reject_archived_accounts_insert
        BEFORE INSERT ON account_transfers
        WHEN EXISTS (
          SELECT 1 FROM accounts
          WHERE id IN (NEW.source_account_id, NEW.destination_account_id)
            AND archived_at IS NOT NULL
        )
        BEGIN
          SELECT RAISE(ABORT, 'Archived accounts cannot be used for new transfers');
        END;

        CREATE TRIGGER transfers_reject_archived_accounts_update
        BEFORE UPDATE OF source_account_id, destination_account_id ON account_transfers
        WHEN (NEW.source_account_id <> OLD.source_account_id
          OR NEW.destination_account_id <> OLD.destination_account_id)
          AND EXISTS (
            SELECT 1 FROM accounts
            WHERE id IN (NEW.source_account_id, NEW.destination_account_id)
              AND archived_at IS NOT NULL
          )
        BEGIN
          SELECT RAISE(ABORT, 'Transfers cannot be moved to archived accounts');
        END;

        CREATE TRIGGER savings_contributions_reject_archived_account_insert
        BEFORE INSERT ON savings_contributions
        WHEN NEW.account_id IS NOT NULL AND EXISTS (
          SELECT 1 FROM accounts
          WHERE id = NEW.account_id AND archived_at IS NOT NULL
        )
        BEGIN
          SELECT RAISE(ABORT, 'Archived accounts cannot be linked to new savings contributions');
        END;

        CREATE TRIGGER savings_contributions_reject_archived_account_update
        BEFORE UPDATE OF account_id ON savings_contributions
        WHEN NEW.account_id IS NOT OLD.account_id
          AND NEW.account_id IS NOT NULL AND EXISTS (
            SELECT 1 FROM accounts
            WHERE id = NEW.account_id AND archived_at IS NOT NULL
          )
        BEGIN
          SELECT RAISE(ABORT, 'Savings contributions cannot be linked to archived accounts');
        END;

        CREATE TRIGGER commitment_payments_reject_archived_account_insert
        BEFORE INSERT ON commitment_payments
        WHEN NEW.transaction_id IS NOT NULL AND EXISTS (
          SELECT 1 FROM transactions t
          JOIN accounts a ON a.id = t.account_id
          WHERE t.id = NEW.transaction_id AND a.archived_at IS NOT NULL
        )
        BEGIN
          SELECT RAISE(ABORT, 'Commitment payments cannot use archived accounts');
        END;

        CREATE TRIGGER commitment_payments_reject_archived_account_update
        BEFORE UPDATE OF transaction_id ON commitment_payments
        WHEN NEW.transaction_id IS NOT OLD.transaction_id
          AND NEW.transaction_id IS NOT NULL AND EXISTS (
            SELECT 1 FROM transactions t
            JOIN accounts a ON a.id = t.account_id
            WHERE t.id = NEW.transaction_id AND a.archived_at IS NOT NULL
          )
        BEGIN
          SELECT RAISE(ABORT, 'Commitment payments cannot use archived accounts');
        END;

        CREATE TRIGGER accounts_prevent_delete_with_history
        BEFORE DELETE ON accounts
        WHEN EXISTS (SELECT 1 FROM transactions WHERE account_id = OLD.id)
          OR EXISTS (
            SELECT 1 FROM account_transfers
            WHERE source_account_id = OLD.id OR destination_account_id = OLD.id
          )
          OR EXISTS (SELECT 1 FROM savings_contributions WHERE account_id = OLD.id)
          OR EXISTS (
            SELECT 1 FROM change_logs
            WHERE entity_type = 'account' AND entity_id = OLD.id
          )
          OR OLD.opening_balance_paise <> 0
        BEGIN
          SELECT RAISE(ABORT, 'Accounts with financial history cannot be deleted; archive instead');
        END;
      `);

      await database.runAsync(
        `INSERT INTO schema_migrations (version, name)
         VALUES (?, ?)`,
        6,
        'account_archival'
      );
    });
  }
}
