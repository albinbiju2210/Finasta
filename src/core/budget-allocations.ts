import type { SQLiteDatabase } from 'expo-sqlite';

export type UpdateBudgetAllocationInput = {
  budgetId: string;
  allocationId: string;
  activePeriodId: string;
  categoryId: string;
  categoryName: string;
  limitPaise: number;
};

function createSnapshotId(): string {
  return `budget_period_allocation_${Date.now()}_${Math.random()
    .toString(36)
    .slice(2, 10)}`;
}

/** Update the current budget allocation without rewriting closed snapshots. */
export async function updateBudgetAllocation(
  database: SQLiteDatabase,
  input: UpdateBudgetAllocationInput
): Promise<void> {
  if (!Number.isSafeInteger(input.limitPaise) || input.limitPaise < 0) {
    throw new Error('Enter a valid non-negative allocation amount.');
  }

  await database.withTransactionAsync(async () => {
    const activeBudget = await database.getFirstAsync<{ id: string }>(
      `SELECT id FROM budgets WHERE id = ? AND is_active = 1`, input.budgetId
    );
    if (!activeBudget) throw new Error('Archived or missing budgets cannot be edited.');
    const allocationUpdate = await database.runAsync(
      `UPDATE budget_allocations
       SET category_id = ?, name = ?, limit_paise = ?
       WHERE id = ? AND budget_id = ?`,
      input.categoryId,
      input.categoryName,
      input.limitPaise,
      input.allocationId,
      input.budgetId
    );

    if (allocationUpdate.changes !== 1) {
      throw new Error('Budget allocation was not found.');
    }

    const snapshotUpdate = await database.runAsync(
      `UPDATE budget_period_allocations
       SET allocation_name_snapshot = ?,
           category_id_snapshot = ?,
           limit_paise = ?
       WHERE allocation_id = ?
         AND budget_period_id = ?`,
      input.categoryName,
      input.categoryId,
      input.limitPaise,
      input.allocationId,
      input.activePeriodId
    );

    if (snapshotUpdate.changes > 1) {
      throw new Error('Active budget snapshot is not unique.');
    }

    if (snapshotUpdate.changes === 0) {
      await database.runAsync(
        `INSERT INTO budget_period_allocations (
          id,
          budget_period_id,
          allocation_id,
          allocation_name_snapshot,
          category_id_snapshot,
          limit_paise,
          rollover_in_paise
        ) VALUES (?, ?, ?, ?, ?, ?, 0)`,
        createSnapshotId(),
        input.activePeriodId,
        input.allocationId,
        input.categoryName,
        input.categoryId,
        input.limitPaise
      );
    }
  });
}
