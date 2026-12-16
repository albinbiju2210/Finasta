import type { SavingsGoal } from '../core/savings-goals';
import { parseAmount } from './transaction-model';

export function savingsAmount(value: string, optional = false) {
  if (optional && (!value.trim() || /^0+(?:\.0{1,2})?$/.test(value.trim()))) return 0;
  const paise = parseAmount(value);
  if (paise === null) throw new Error('Enter a positive INR amount with at most two decimal places.');
  return paise;
}

export function savingsProgress(saved: number, target: number) {
  const remaining = Math.max(0, target - saved);
  const fraction = target ? Math.min(saved / target, 1) : 0;
  const percent = target ? remaining ? Math.min(99, Math.floor(saved * 100 / target)) : 100 : 0;
  return { remaining, fraction, percent };
}

export function savingsSummary(goals: SavingsGoal[]) {
  let active = 0, completed = 0, saved = 0, target = 0, remaining = 0;
  for (const goal of goals) {
    if (goal.archived) continue;
    if (goal.status === 'completed') completed++;
    if (goal.status !== 'active') continue;
    active++;
    saved += goal.contributed_paise;
    target += goal.target_amount_paise;
    remaining += Math.max(0, goal.target_amount_paise - goal.contributed_paise);
  }
  if (![saved, target, remaining].every(Number.isSafeInteger)) {
    return null;
  }
  return { ...savingsProgress(saved, target), active, completed, saved, target, remaining };
}

export function goalState(goal: SavingsGoal, today: string) {
  const { status, target_date: due, contributed_paise: saved, target_amount_paise: target } = goal;
  if (status !== 'active') return status[0].toUpperCase() + status.slice(1);
  if (due && due < today && saved < target) return 'Overdue';
  if (!saved) return 'Not started';
  return saved / target >= 0.9 ? 'Near target' : 'In progress';
}

// A synchronous lock also catches two presses in one render cycle.
export async function submitOnce(lock: { current: boolean }, work: () => Promise<void>) {
  if (lock.current) return;
  lock.current = true;
  try { await work(); } finally { lock.current = false; }
}
