import type { SQLiteDatabase } from 'expo-sqlite';

export type SavingsGoalStatus = 'active' | 'paused' | 'completed' | 'cancelled';

export type SavingsGoal = {
  id: string;
  name: string;
  description: string | null;
  target_amount_paise: number;
  target_date: string | null;
  start_date: string;
  status: SavingsGoalStatus;
  contributed_paise: number;
};

export type SavingsContribution = {
  id: string;
  amount_paise: number;
  contributed_at: string;
  notes: string | null;
};

function isDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function createCandidateId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

async function getUnusedId(
  database: SQLiteDatabase,
  table: 'savings_goals' | 'savings_contributions',
  prefix: string
): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const id = createCandidateId(prefix);
    const existing = await database.getFirstAsync<{ id: string }>(
      `SELECT id FROM ${table} WHERE id = ?`,
      id
    );
    if (!existing) return id;
  }

  throw new Error('Could not create a unique savings record ID.');
}

export async function listSavingsGoals(
  database: SQLiteDatabase
): Promise<SavingsGoal[]> {
  return database.getAllAsync<SavingsGoal>(`
    SELECT g.id, g.name, g.description, g.target_amount_paise,
           g.target_date, g.start_date, g.status,
           COALESCE(SUM(c.amount_paise), 0) AS contributed_paise
    FROM savings_goals g
    LEFT JOIN savings_contributions c ON c.goal_id = g.id
    GROUP BY g.id
    ORDER BY CASE g.status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 ELSE 2 END,
             g.created_at DESC
  `);
}

export async function listSavingsContributions(
  database: SQLiteDatabase,
  goalId: string
): Promise<SavingsContribution[]> {
  return database.getAllAsync<SavingsContribution>(
    `SELECT id, amount_paise, contributed_at, notes
     FROM savings_contributions
     WHERE goal_id = ?
     ORDER BY contributed_at DESC, created_at DESC`,
    goalId
  );
}

export async function createSavingsGoal(
  database: SQLiteDatabase,
  input: {
    name: string;
    targetAmountPaise: number;
    startDate: string;
    targetDate?: string | null;
    description?: string | null;
  }
): Promise<string> {
  const name = input.name.trim();
  if (!name) throw new Error('Enter a goal name.');
  if (!Number.isSafeInteger(input.targetAmountPaise) || input.targetAmountPaise <= 0) {
    throw new Error('Enter a valid target amount.');
  }
  if (!isDateOnly(input.startDate)) throw new Error('Enter a valid start date.');
  if (input.targetDate && !isDateOnly(input.targetDate)) {
    throw new Error('Enter a valid target date.');
  }
  if (input.targetDate && input.targetDate < input.startDate) {
    throw new Error('Target date cannot be before the start date.');
  }

  const id = await getUnusedId(database, 'savings_goals', 'savings_goal');
  await database.runAsync(
    `INSERT INTO savings_goals
       (id, name, description, target_amount_paise, target_date, start_date)
     VALUES (?, ?, ?, ?, ?, ?)`,
    id,
    name,
    input.description?.trim() || null,
    input.targetAmountPaise,
    input.targetDate || null,
    input.startDate
  );
  return id;
}

export async function recordSavingsContribution(
  database: SQLiteDatabase,
  input: { goalId: string; amountPaise: number; contributedAt: string; notes?: string }
): Promise<void> {
  if (!input.goalId.trim()) throw new Error('Select a savings goal.');
  if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) {
    throw new Error('Enter a valid contribution amount.');
  }
  if (!isDateOnly(input.contributedAt)) throw new Error('Enter a valid contribution date.');

  await database.withTransactionAsync(async () => {
    const goal = await database.getFirstAsync<{
      target_amount_paise: number;
      status: SavingsGoalStatus;
    }>(
      'SELECT target_amount_paise, status FROM savings_goals WHERE id = ?',
      input.goalId
    );
    if (!goal) throw new Error('Savings goal was not found.');
    if (goal.status !== 'active') throw new Error('Resume this goal before adding a contribution.');

    const id = await getUnusedId(database, 'savings_contributions', 'savings_contribution');
    await database.runAsync(
      `INSERT INTO savings_contributions
         (id, goal_id, amount_paise, contributed_at, notes)
       VALUES (?, ?, ?, ?, ?)`,
      id,
      input.goalId,
      input.amountPaise,
      input.contributedAt,
      input.notes?.trim() || null
    );

    const total = await database.getFirstAsync<{ total_paise: number }>(
      `SELECT COALESCE(SUM(amount_paise), 0) AS total_paise
       FROM savings_contributions WHERE goal_id = ?`,
      input.goalId
    );
    if ((total?.total_paise ?? 0) >= goal.target_amount_paise) {
      await database.runAsync(
        `UPDATE savings_goals SET status = 'completed',
         updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        input.goalId
      );
    }
  });
}

export async function setSavingsGoalPaused(
  database: SQLiteDatabase,
  goalId: string,
  paused: boolean
): Promise<void> {
  const status = paused ? 'paused' : 'active';
  const result = await database.runAsync(
    `UPDATE savings_goals SET status = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ? AND status IN ('active', 'paused')`,
    status,
    goalId
  );
  if (result.changes !== 1) throw new Error('Active or paused savings goal was not found.');
}

export async function cancelSavingsGoal(
  database: SQLiteDatabase,
  goalId: string
): Promise<void> {
  if (!goalId.trim()) throw new Error('Savings goal ID is required.');

  const result = await database.runAsync(
    `UPDATE savings_goals
     SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP
     WHERE id = ? AND status IN ('active', 'paused')`,
    goalId
  );

  if (result.changes !== 1) {
    throw new Error('Active or paused savings goal was not found.');
  }
}
