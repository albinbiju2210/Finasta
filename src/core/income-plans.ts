import type { SQLiteDatabase } from 'expo-sqlite';

export type IncomeType =
  | 'salary'
  | 'allowance'
  | 'delivery'
  | 'freelance'
  | 'business'
  | 'investment'
  | 'other';

export type IncomeFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'irregular';

export type IncomePlan = {
  id: string;
  name: string;
  description: string | null;
  income_type: IncomeType;
  expected_amount_paise: number;
  frequency: IncomeFrequency;
  start_date: string;
  end_date: string | null;
  is_active: number;
};

export type IncomePlanInput = {
  name: string;
  description?: string;
  incomeType: IncomeType;
  expectedAmountPaise: number;
  frequency: IncomeFrequency;
  startDate: string;
  endDate?: string | null;
};

function isDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

async function getUnusedPlanId(database: SQLiteDatabase): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const id = `income_plan_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
    const existing = await database.getFirstAsync<{ id: string }>(
      'SELECT id FROM income_plans WHERE id = ?',
      id
    );
    if (!existing) return id;
  }
  throw new Error('Could not create a unique income plan ID.');
}

function validateIncomePlanInput(input: IncomePlanInput): {
  name: string;
  description: string | null;
} {
  const name = input.name.trim();
  if (!name) throw new Error('Enter an income source name.');
  if (!Number.isSafeInteger(input.expectedAmountPaise) || input.expectedAmountPaise < 0) {
    throw new Error('Enter a valid expected amount.');
  }
  if (!isDateOnly(input.startDate)) throw new Error('Enter a valid start date.');
  if (input.endDate && !isDateOnly(input.endDate)) throw new Error('Enter a valid end date.');
  if (input.endDate && input.endDate < input.startDate) {
    throw new Error('End date cannot be before the start date.');
  }

  return { name, description: input.description?.trim() || null };
}

export async function listIncomePlans(
  database: SQLiteDatabase
): Promise<IncomePlan[]> {
  return database.getAllAsync<IncomePlan>(`
    SELECT id, name, description, income_type, expected_amount_paise,
           frequency, start_date, end_date, is_active
    FROM income_plans
    ORDER BY is_active DESC, start_date DESC, created_at DESC
  `);
}

export async function createIncomePlan(
  database: SQLiteDatabase,
  input: IncomePlanInput
): Promise<string> {
  const { name, description } = validateIncomePlanInput(input);

  const id = await getUnusedPlanId(database);
  await database.runAsync(
    `INSERT INTO income_plans
       (id, name, description, income_type, expected_amount_paise,
        frequency, start_date, end_date)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    name,
    description,
    input.incomeType,
    input.expectedAmountPaise,
    input.frequency,
    input.startDate,
    input.endDate || null
  );
  return id;
}

export async function updateIncomePlan(
  database: SQLiteDatabase,
  planId: string,
  input: IncomePlanInput
): Promise<void> {
  if (!planId.trim()) throw new Error('Income plan ID is required.');
  const { name, description } = validateIncomePlanInput(input);

  const result = await database.runAsync(
    `UPDATE income_plans
     SET name = ?, description = ?, income_type = ?,
         expected_amount_paise = ?, frequency = ?, start_date = ?,
         end_date = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    name,
    description,
    input.incomeType,
    input.expectedAmountPaise,
    input.frequency,
    input.startDate,
    input.endDate || null,
    planId
  );

  if (result.changes !== 1) throw new Error('Income plan was not found.');
}

export async function setIncomePlanActive(
  database: SQLiteDatabase,
  planId: string,
  active: boolean
): Promise<void> {
  const result = await database.runAsync(
    `UPDATE income_plans
     SET is_active = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    active ? 1 : 0,
    planId
  );
  if (result.changes !== 1) throw new Error('Income plan was not found.');
}
