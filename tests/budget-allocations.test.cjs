const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const typescript = require('typescript');

let DatabaseSync;
try {
  ({ DatabaseSync } = require('node:sqlite'));
} catch {
  // Keep the money and allocation service tests usable without node:sqlite.
}

require.extensions['.ts'] = (module, filename) => {
  const source = fs.readFileSync(filename, 'utf8');
  const { outputText } = typescript.transpileModule(source, {
    compilerOptions: {
      module: typescript.ModuleKind.CommonJS,
      target: typescript.ScriptTarget.ES2022,
    },
  });

  module._compile(outputText, filename);
};

const { updateBudgetAllocation } = require('../src/core/budget-allocations.ts');

const sqliteTest = DatabaseSync ? test : test.skip;

function createFixture() {
  const connection = new DatabaseSync(':memory:');
  connection.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE budgets (
      id TEXT PRIMARY KEY NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE budget_periods (
      id TEXT PRIMARY KEY NOT NULL,
      budget_id TEXT NOT NULL,
      FOREIGN KEY (budget_id) REFERENCES budgets(id) ON DELETE CASCADE
    );
    CREATE TABLE budget_allocations (
      id TEXT PRIMARY KEY NOT NULL,
      budget_id TEXT NOT NULL,
      category_id TEXT,
      name TEXT NOT NULL,
      limit_paise INTEGER NOT NULL,
      FOREIGN KEY (budget_id) REFERENCES budgets(id) ON DELETE CASCADE
    );
    CREATE TABLE budget_period_allocations (
      id TEXT PRIMARY KEY NOT NULL,
      budget_period_id TEXT NOT NULL,
      allocation_id TEXT,
      allocation_name_snapshot TEXT NOT NULL,
      category_id_snapshot TEXT,
      limit_paise INTEGER NOT NULL,
      rollover_in_paise INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (budget_period_id) REFERENCES budget_periods(id) ON DELETE CASCADE,
      FOREIGN KEY (allocation_id) REFERENCES budget_allocations(id) ON DELETE SET NULL
    );

    INSERT INTO budgets (id) VALUES ('budget-1');
    INSERT INTO budget_periods (id, budget_id) VALUES
      ('period-closed', 'budget-1'),
      ('period-active', 'budget-1');
    INSERT INTO budget_allocations
      (id, budget_id, category_id, name, limit_paise)
      VALUES ('allocation-1', 'budget-1', 'cat-old', 'Old category', 5000);
    INSERT INTO budget_period_allocations
      (id, budget_period_id, allocation_id,
       allocation_name_snapshot, category_id_snapshot, limit_paise)
      VALUES
        ('snapshot-closed', 'period-closed', 'allocation-1',
         'Old category', 'cat-old', 5000),
        ('snapshot-active', 'period-active', 'allocation-1',
         'Old category', 'cat-old', 5000);
  `);

  const database = {
    async withTransactionAsync(callback) {
      connection.exec('BEGIN');
      try {
        await callback();
        connection.exec('COMMIT');
      } catch (error) {
        connection.exec('ROLLBACK');
        throw error;
      }
    },
    async runAsync(sql, ...parameters) {
      return connection.prepare(sql).run(...parameters);
    },
    async getFirstAsync(sql, ...parameters) {
      return connection.prepare(sql).get(...parameters) ?? null;
    },
  };

  return { connection, database };
}

if (DatabaseSync) {
  test('allocation edits update only the active snapshot', async () => {
    const { connection, database } = createFixture();

    try {
      await updateBudgetAllocation(database, {
        budgetId: 'budget-1',
        allocationId: 'allocation-1',
        activePeriodId: 'period-active',
        categoryId: 'cat-new',
        categoryName: 'New category',
        limitPaise: 9000,
      });

      const snapshots = connection
        .prepare(`
          SELECT budget_period_id, allocation_name_snapshot,
                 category_id_snapshot, limit_paise
          FROM budget_period_allocations
          ORDER BY budget_period_id
        `)
        .all();

      assert.equal(snapshots[0].budget_period_id, 'period-active');
      assert.equal(snapshots[0].allocation_name_snapshot, 'New category');
      assert.equal(snapshots[0].category_id_snapshot, 'cat-new');
      assert.equal(snapshots[0].limit_paise, 9000);
      assert.equal(snapshots[1].budget_period_id, 'period-closed');
      assert.equal(snapshots[1].allocation_name_snapshot, 'Old category');
      assert.equal(snapshots[1].category_id_snapshot, 'cat-old');
      assert.equal(snapshots[1].limit_paise, 5000);
    } finally {
      connection.close();
    }
  });

  test('allocation edits create a missing active snapshot without changing closed periods', async () => {
    const { connection, database } = createFixture();

    try {
      connection
        .prepare(
          'DELETE FROM budget_period_allocations WHERE budget_period_id = ?'
        )
        .run('period-active');

      await updateBudgetAllocation(database, {
        budgetId: 'budget-1',
        allocationId: 'allocation-1',
        activePeriodId: 'period-active',
        categoryId: 'cat-new',
        categoryName: 'New category',
        limitPaise: 9000,
      });

      assert.equal(
        connection
          .prepare(
            'SELECT COUNT(*) AS count FROM budget_period_allocations WHERE budget_period_id = ?'
          )
          .get('period-active').count,
        1
      );
      assert.equal(
        connection
          .prepare(
            'SELECT limit_paise FROM budget_period_allocations WHERE budget_period_id = ?'
          )
          .get('period-closed').limit_paise,
        5000
      );
    } finally {
      connection.close();
    }
  });
} else {
  test.skip('budget snapshot integration tests require node:sqlite', () => {});
}
