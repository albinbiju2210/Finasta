import { verifyBacking } from './database/integrity';
import type { SQLiteDatabase } from 'expo-sqlite';
import { block, root } from './database/ownership';

const states = new WeakMap<SQLiteDatabase, 'starting' | 'failed' | 7>();

export function setState(db: SQLiteDatabase, state: 'starting' | 'failed' | 7) {
  states.set(root(db), state);
  block(db, state === 'failed' ? 'Database integrity check failed. Posting disabled.' : undefined);
}

export function personalEnabled(db: SQLiteDatabase) {
  return states.get(root(db)) === 7;
}

// Read schema identity before each reporting entry. A wrapper gets no inherited trust.
// Minimal legacy read adapters without a registry must have no personal objects.
export async function reportSource(db: SQLiteDatabase) {
  const identity = root(db);
  const state = states.get(identity);
  if (state === 'starting' || state === 'failed') throw new Error('Database initialization incomplete.');
  const [objects] = await db.getAllAsync<{ registry: number; ledger: number; view_ok: number }>(`
    SELECT count(CASE WHEN name='schema_migrations' THEN 1 END) registry,
      count(CASE WHEN name GLOB 'personal_*' THEN 1 END) ledger,
      count(CASE WHEN name='personal_report_entries' AND type='view' THEN 1 END) view_ok
    FROM sqlite_master`);
  const version = objects.registry ? (await db.getFirstAsync<{v:number}>(
    'SELECT max(version) v FROM schema_migrations'))?.v : undefined;
  if (state !== states.get(identity)) throw new Error('Database initialization changed.');
  if (version === 7 && state === 7 && objects.view_ok) {
    try {
      await verifyBacking(identity, false);
    } catch (error) {
      setState(identity,'failed');
      throw error;
    }
    return 'personal_report_entries';
  }
  if (db.databasePath === undefined && !objects.ledger && !state && (version === 6 || !objects.registry)) return 'transactions';
  if (state===7) setState(identity,'failed');
  throw new Error('Unverified reporting schema or missing classification view. Reopen FINASTA.');
}

export function movementFields(db: SQLiteDatabase) {
  return personalEnabled(db)
    ? 'o.label AS personal_label, o.principal, o.interest, o.interest_type, o.adjustment, o.agreement_id,'
    : '';
}
export function movementJoin(db: SQLiteDatabase) {
  return personalEnabled(db) ? 'LEFT JOIN personal_postings o ON o.transaction_id=t.id' : '';
}

export function signedTotal(total: number, change: number) {
  const next = total + change;
  if (!Number.isSafeInteger(change) || !Number.isSafeInteger(next)) {
    throw new Error('Report exceeds safe integer paise.');
  }
  return next;
}
