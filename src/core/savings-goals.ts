import { changes, logChange, today } from './journal';
import { personalEnabled } from './report-source';
import { transaction , statement } from './database/ownership';
import type { SQLiteDatabase } from 'expo-sqlite';

export type SavingsGoalStatus = 'active' | 'paused' | 'completed' | 'cancelled';

export const goalIcons = ['Goal', 'Travel', 'Home', 'Study', 'Reserve'] as const;
export type GoalIcon = typeof goalIcons[number];

export type SavingsGoal = {
  icon: GoalIcon;
  archived: boolean;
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

type Row = Omit<SavingsGoal, 'icon' | 'archived'> & { configuration_json?: string };

function metadata(row: Pick<Row, 'configuration_json'>) {
  // A malformed legacy preference must not prevent Home from loading the ledger.
  let config;
  try {
    config = JSON.parse(row.configuration_json ?? '{}');
  } catch {
    return { icon: 'Goal' as const, archived: false };
  }
  const icon: GoalIcon = goalIcons.includes(config?.savingsIcon) ? config.savingsIcon : 'Goal';
  return { icon, archived: config?.savingsArchived === true };
}

// Corrections never mutate the original contribution. One signed adjustment per review.
function adjustment(db:SQLiteDatabase, goal:string) {
  return personalEnabled(db) ? ` + COALESCE((SELECT SUM(json_extract(new_values_json,'$.delta'))
    FROM change_logs WHERE entity_type='saving' AND entity_id=${goal}),0)` : '';
}

async function readGoals(database: SQLiteDatabase, highlights: boolean): Promise<SavingsGoal[]> {
  const rows = await database.getAllAsync<Row>(`
    SELECT g.*, COALESCE(SUM(c.amount_paise), 0)${adjustment(database,"g.id")} AS contributed_paise
    FROM savings_goals g
    LEFT JOIN savings_contributions c ON c.goal_id = g.id
    ${highlights ? "WHERE g.status IN ('active', 'paused')" : ''}
    GROUP BY g.id
    ORDER BY ${highlights ? 'g.priority DESC' : "CASE g.status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 ELSE 2 END"},
             g.created_at DESC, g.id DESC
  `);
  return rows.map(row => {
    if (!Number.isSafeInteger(row.contributed_paise) || !Number.isSafeInteger(row.target_amount_paise)) {
      throw new Error('Savings amount exceeds the supported range.');
    }
    return { ...row, ...metadata(row) };
  });
}

export function listSavingsGoals(database: SQLiteDatabase) {
  return readGoals(database, false);
}

export async function savingsHighlights(database: SQLiteDatabase) {
  return (await readGoals(database, true)).filter(g => !g.archived).slice(0, 5).map(g => ({
    id: g.id, name: g.name, savedPaise: g.contributed_paise, targetPaise: g.target_amount_paise,
  }));
}

async function currentGoal(database: SQLiteDatabase, id: string) {
  const row = await database.getFirstAsync<Omit<Row, 'contributed_paise'>>('SELECT * FROM savings_goals WHERE id = ?', id);
  if (!row) throw new Error('Savings goal was not found.');
  if (metadata(row).archived) throw new Error('Restore this goal first.');
  return row;
}

export async function listSavingsContributions(
  database: SQLiteDatabase,
  goalId: string
): Promise<SavingsContribution[]> {
  return database.getAllAsync<SavingsContribution>(
    `SELECT id, amount_paise, contributed_at, notes
     FROM savings_contributions
     WHERE goal_id = ?
     ORDER BY contributed_at DESC, created_at DESC, rowid DESC`,
    goalId
  );
}

type GoalFields = {
  name: string;
  targetAmountPaise: number;
  targetDate?: string | null;
  description?: string | null;
  icon?: GoalIcon;
};
type Contribution = { request?:string; goalId: string; amountPaise: number; contributedAt: string; notes?: string };

export function validateGoal(input: GoalFields & { startDate: string }) {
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
  if (input.icon && !goalIcons.includes(input.icon)) throw new Error('Select a valid goal icon.');
}

export async function createSavingsGoal(
  database: SQLiteDatabase,
  input: GoalFields & { startDate: string; initialPaise?: number }
): Promise<string> {
  validateGoal(input);
  const id = await getUnusedId(database, 'savings_goals', 'savings_goal');
  await database.withTransactionAsync(async () => {
    await database.runAsync(
      `INSERT INTO savings_goals
         (id, name, description, target_amount_paise, target_date, start_date)
       VALUES (?, ?, ?, ?, ?, ?)`,
      id, input.name.trim(), input.description?.trim() || null,
      input.targetAmountPaise, input.targetDate || null, input.startDate
    );
    if (input.icon && input.icon !== 'Goal') {
      await database.runAsync('UPDATE savings_goals SET configuration_json = ? WHERE id = ?',
        JSON.stringify({ savingsIcon: input.icon }), id);
    }
    if (input.initialPaise !== undefined && input.initialPaise !== 0) {
      await insertContribution(database, { goalId: id, amountPaise: input.initialPaise,
        contributedAt: input.startDate, notes: 'Initial savings' });
    }
  });
  return id;
}

export async function updateSavingsGoal(database: SQLiteDatabase, id: string, fields: GoalFields) {
  await database.withTransactionAsync(async () => {
    const goal = await currentGoal(database, id);
    validateGoal({ ...fields, startDate: goal.start_date });
    const result = await database.runAsync(
      `UPDATE savings_goals SET name = ?, description = ?, target_amount_paise = ?, target_date = ?,
         configuration_json = json_set(configuration_json, '$.savingsIcon', ?),
         status = CASE WHEN (SELECT COALESCE(SUM(amount_paise),0) FROM savings_contributions
                            WHERE goal_id = savings_goals.id)${adjustment(database,"savings_goals.id")} >= ? THEN 'completed' ELSE status END,
         updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND status IN ('active','paused')`,
      fields.name.trim(), fields.description?.trim() || null, fields.targetAmountPaise,
      fields.targetDate || null, fields.icon ?? metadata(goal).icon, fields.targetAmountPaise, id
    );
    if (result.changes !== 1) throw new Error('Only active or paused goals can be edited.');
  });
}

// Archiving is independent of lifecycle. Restoring never reopens a completed or cancelled goal.
export async function setSavingsArchived(database: SQLiteDatabase, id: string, archived: boolean) {
  const result = await statement(database,
    `UPDATE savings_goals SET configuration_json = CASE WHEN ? = 1
        THEN json_set(configuration_json, '$.savingsArchived', json('true'))
        ELSE json_remove(configuration_json, '$.savingsArchived') END,
       updated_at = CURRENT_TIMESTAMP
     WHERE id = ? AND json_type(configuration_json) = 'object'
       AND COALESCE(json_type(configuration_json, '$.savingsArchived'), '') ${archived ? '!=' : '='} 'true'`,
    archived ? 1 : 0, id
  );
  if (result.changes !== 1) throw new Error('Goal unavailable or already updated. Refresh and try again.');
}

export async function recordSavingsContribution(database: SQLiteDatabase, input: Contribution) {
  await database.withTransactionAsync(() => insertContribution(database, input));
}

async function insertContribution(database: SQLiteDatabase, input: Contribution) {
  if (!input.goalId.trim()) throw new Error('Select a savings goal.');
  if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) {
    throw new Error('Enter a valid contribution amount.');
  }
  if (!isDateOnly(input.contributedAt)) throw new Error('Enter a valid contribution date.');
  const goal = await currentGoal(database, input.goalId);
  if (goal.status !== 'active') throw new Error('Resume this goal before adding a contribution.');
  const id = input.request || await getUnusedId(database, 'savings_contributions', 'savings_contribution');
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
    `SELECT COALESCE(SUM(amount_paise), 0)${adjustment(database,"?")} AS total_paise
     FROM savings_contributions WHERE goal_id = ?`,
    ...(personalEnabled(database)?[input.goalId]:[]),input.goalId
  );
  if (!Number.isSafeInteger(total?.total_paise)) throw new Error('Contribution total is too large.');
  if ((total?.total_paise ?? 0) >= goal.target_amount_paise) {
    await database.runAsync(
      `UPDATE savings_goals SET status = 'completed',
       updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      input.goalId
    );
  }
}

export async function setSavingsGoalPaused(
  database: SQLiteDatabase,
  goalId: string,
  paused: boolean
): Promise<void> {
  await currentGoal(database, goalId);
  const status = paused ? 'paused' : 'active';
  const result = await statement(database,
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
  await currentGoal(database, goalId);

  const result = await statement(database,
    `UPDATE savings_goals
     SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP
     WHERE id = ? AND status IN ('active', 'paused')`,
    goalId
  );

  if (result.changes !== 1) {
    throw new Error('Active or paused savings goal was not found.');
  }
}

export type SavingLine = SavingsContribution & { original?:string; reversed?:boolean; previous?:boolean };

export async function savingHistory(db:SQLiteDatabase, goalId:string) {
  const base:SavingLine[]=await listSavingsContributions(db,goalId);
  const events=await changes(db,'saving',goalId,-1);
  const seen=new Set<string>();
  return [...events.map(event=>{
    const next=JSON.parse(event.new_values_json!);
    return {...next, id:event.id} as SavingLine;
  }),...base].map(line=>{
    const key=line.original??line.id;
    const previous=seen.has(key);
    seen.add(key);
    return {...line,previous};
  });
}

export function checkTimeline(lines:SavingLine[]) {
  let total=0;
  const daily=new Map<string,number>();
  for(const x of lines){
    if(x.previous||x.reversed)continue;
    if(!Number.isSafeInteger(x.amount_paise)||!x.amount_paise||!isDateOnly(x.contributed_at.slice(0,10)))
      throw Error('Invalid savings history.');
    const day=x.contributed_at.slice(0,10);
    const sum=(daily.get(day)??0)+x.amount_paise;
    if(!Number.isSafeInteger(sum))throw Error('Savings amount too large.');
    daily.set(day,sum);
  }
  for(const day of [...daily.keys()].sort()){
    total+=daily.get(day)!;
    if(!Number.isSafeInteger(total)||total<0) throw Error('Insufficient savings on '+day+'. Check later withdrawals too.');
  }
  return total;
}

export function adjustSaving(db:SQLiteDatabase,input:{goalId:string; request:string; amount:number; day:string;
  notes:string; previousId?:string; reverse?:boolean; expected:number}) {
  return transaction(db,async tx=>{
    const goal=await currentGoal(tx,input.goalId);
    if(!personalEnabled(tx)||goal.status==='cancelled'||!input.request)throw Error('Goal unavailable.');
    const lines=await savingHistory(tx,goal.id);
    const old=lines.find(x=>x.id===input.previousId&&!x.previous&&!x.reversed);
    if(checkTimeline(lines)!==input.expected || (input.previousId&&!old))throw Error('History changed. Refresh this goal.');
    if(!isDateOnly(input.day)||input.day<goal.start_date||input.day>today())throw Error('Use a date from the start of the goal through today.');
    if(!Number.isSafeInteger(input.amount)||input.amount<=0||(!old&&input.reverse))throw Error('Enter a positive amount.');
    if(old && await tx.getFirstAsync('SELECT id FROM savings_contributions WHERE id=? AND (account_id IS NOT NULL OR transaction_id IS NOT NULL)',old.original??old.id))
      throw Error('Linked historical savings cannot be corrected here.');
    const amount=input.reverse?0:old&&old.amount_paise>0?input.amount:-input.amount;
    const next={id:input.request,original:old?.original??old?.id??input.request,amount_paise:amount,
      contributed_at:input.day,notes:input.notes.trim(),reversed:!!input.reverse,delta:amount-(old?.amount_paise??0)};
    const total=checkTimeline([...lines.filter(x=>x!==old),next]);
    await logChange(tx,'saving',goal.id,old,next,input.reverse?'Reverse':old?'Correct':'Withdraw',input.request);
    await tx.runAsync("UPDATE savings_goals SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",
      total>=goal.target_amount_paise?'completed':goal.status==='paused'?'paused':'active',goal.id);
  });
}
