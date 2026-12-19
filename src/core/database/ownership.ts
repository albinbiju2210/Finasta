import type { SQLiteDatabase as DB, SQLiteBindValue } from 'expo-sqlite';

// One owner per provider. SQLite arbitrates competing connections.
// A scoped handle composes helpers inside an existing owner without requeueing.
type Owner = { tail: Promise<void>; transaction: DB['withTransactionAsync']; blocked?: string };
const owners = new WeakMap<DB, Owner>();
const scopes = new WeakMap<DB, { active: boolean; root: DB }>();

export function root(db: DB) {
  const scope = scopes.get(db);
  if (scope && !scope.active) throw new Error('Transaction has ended.');
  return scope?.root ?? db;
}

export function install(db: DB) {
  if (owners.has(db)) return;
  const owner = { tail: Promise.resolve(), transaction: db.withTransactionAsync.bind(db) };
  owners.set(db, owner);
  db.withTransactionAsync = task => exclusive(db, () => owner.transaction(task));
}

export function block(db: DB, reason?: string) {
  const owner = owners.get(root(db));
  if (owner) owner.blocked = reason;
}

export function exclusive<T>(db: DB, task: () => Promise<T>): Promise<T> {
  const owner = owners.get(root(db));
  if (!owner || scopes.has(db)) return task();
  const result = owner.tail.then(() => {
    if (owner.blocked) throw new Error(owner.blocked);
    return task();
  });
  owner.tail = result.then(() => undefined, () => undefined);
  return result;
}

export function statement(db: DB, sql: string, ...args: SQLiteBindValue[]) {
  return exclusive(db, () => db.runAsync(sql, ...args));
}

// Only the outer promise represents a commit. Pass tx to every nested service.
export async function transaction<T>(db: DB, task: (tx: DB) => Promise<T>): Promise<T> {
  if (root(db) !== db) return task(db);
  return scoped(db, db.withTransactionAsync.bind(db), task);
}

// Startup must reserve the owner BEFORE setting connection pragmas. Calling
// the wrapped withTransactionAsync from inside that reservation would deadlock.
let startupTail = Promise.resolve();
export function initializeOwned(db: DB, setup: (begin: (task: (tx: DB) => Promise<void>) => Promise<void>) => Promise<void>) {
  install(db);
  const owner = owners.get(db)!;
  // Expo may return distinct wrappers for the same native connection. Serialize
  // the short bootstrap phase across handles, never the normal application reads.
  const pending = Promise.all([startupTail, owner.tail]).then(() =>
    setup(task => scoped(db, owner.transaction, task))
  );
  startupTail = owner.tail = pending.then(() => undefined, () => undefined);
  return pending;
}

async function scoped<T>(db: DB, begin: DB['withTransactionAsync'], task: (tx: DB) => Promise<T>): Promise<T> {
  let result!: T;
  await begin(async () => {
    const scope = { active: true, root: db };
    const tx = new Proxy(db, {
      get(target, prop) {
        if (!scope.active) throw new Error('Transaction has ended.');
        if (prop === 'withTransactionAsync') return (work: () => Promise<void>) => work();
        const value = Reflect.get(target, prop, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    scopes.set(tx, scope);
    try { result = await task(tx); } finally { scope.active = false; }
  });
  return result;
}
