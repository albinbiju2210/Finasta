import type { SQLiteDatabase as DB } from 'expo-sqlite';
import { sha256 } from 'js-sha256';
import { validateLedger } from './database/personal';
import { transaction, root } from './database/ownership';
import { getAccountBalances, getAvailableBalancePaise } from './account-balances';

type Value = string | number | null;
type Table = { name: string; columns: string[]; rows: Value[][] };
type Image = { format: 1; product: 'FINASTA'; schema: 7|8; version: string; created: string; counts:number[]; tables: Table[] };
export const maximumBytes = 32 * 1024 * 1024;
const invalid = () => new Error('Incomplete, damaged or incompatible FINASTA backup. Choose a complete v7 or v8 backup.');
function requireValid(value: unknown): asserts value {
  if (!value) throw invalid();
}
function quote(name:string) {
  requireValid(/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(name));
  return '"' + name + '"';
}
function validCell(v: unknown) {
  return v === null || Number.isSafeInteger(v) || (typeof v === 'string' && !v.includes('\0'));
}

async function catalogue(db: DB) {
  const tables = await db.getAllAsync<{name:string}>(`SELECT name FROM sqlite_master
    WHERE type='table' AND name!='android_metadata'
    AND (name NOT GLOB 'sqlite_*' OR name='sqlite_sequence') ORDER BY name`);
  return Promise.all(tables.map(async ({name}) => {
    const columns = await db.getAllAsync<{name:string}>(`PRAGMA table_info(${quote(name)})`);
    return {name, columns: ['rowid', ...columns.map(c => c.name)]};
  }));
}

// Data only. Never import SQL, triggers or file paths from the selected file.
async function snapshot(db: DB) {
  await validateLedger(db);
  getAvailableBalancePaise(await getAccountBalances(db));
  const tables: Table[] = [];
  for (const table of await catalogue(db)) {
    const rows = await db.getAllAsync<Record<string,Value>>(
      `SELECT rowid AS _position, * FROM ${quote(table.name)} ORDER BY rowid`);
    const values = rows.map(row => table.columns.map((c,i) => {
      const cell = row[i ? c : '_position'];
      requireValid(validCell(cell));
      return cell;
    }));
    tables.push({...table,rows:values});
  }
  return tables;
}

export async function exportBackup(db: DB, version:string) {
  const tables = await transaction(db,snapshot);
  const image: Image = {format:1,product:'FINASTA',schema:8,version,
    created:new Date().toISOString(),counts:tables.map(t=>t.rows.length),tables};
  const payload = JSON.stringify(image);
  const text = JSON.stringify({sha256:sha256(payload),image});
  if (new TextEncoder().encode(text).length > maximumBytes) throw Error('Backup exceeds the 32 MiB export limit. No partial file was created.');
  return text;
}

function decode(text: string): Image {
  try {
    requireValid(text.length <= maximumBytes && new TextEncoder().encode(text).length <= maximumBytes);
    const {image,sha256:check} = JSON.parse(text);
    requireValid(image?.product === 'FINASTA' && image.format === 1 && [7,8].includes(image.schema) &&
      typeof image.version === 'string' && image.version.length > 0 && image.version.length < 80 &&
      typeof image.created === 'string' && new Date(image.created).toISOString() === image.created &&
      Array.isArray(image.tables) && Array.isArray(image.counts) && image.counts.length === image.tables.length &&
      image.tables.every((t:Table,i:number) => t.rows.length === image.counts[i]) && sha256(JSON.stringify(image)) === check);
    return image;
  } catch { throw invalid(); }
}

// DDL is transactional in SQLite. Recreate only the locally validated guards.
// Deferred keys permit the request/operation cycles. No FK switch or file swap.
async function replace(tx: DB, image: Image) {
  await validateLedger(tx);
  const schema = await catalogue(tx);
  if(image.schema===7) {
    // A verified pre-card image gains only an empty journal and a migration marker.
    const i=schema.findIndex(t=>t.name==='card_events');
    const history=image.tables.find(t=>t.name==='schema_migrations');
    requireValid(i>=0 && history?.rows.length===7 && !image.tables.some(t=>t.name==='card_events'));
    image.tables.splice(i,0,{...schema[i],rows:[]});
    history.rows.push([8,8,'card_liabilities',new Date().toISOString().slice(0,19).replace('T',' ')]);
  }
  requireValid(image.tables.length === schema.length);
  for (const [i,{name,columns}] of schema.entries()) {
    const data = image.tables[i];
    requireValid(data?.name === name && JSON.stringify(columns) === JSON.stringify(data.columns) &&
      Array.isArray(data.rows) && data.rows.every(r => Array.isArray(r) && r.length === columns.length && r.every(validCell)));
  }
  const triggers = await tx.getAllAsync<{name:string;sql:string}>(
    "SELECT name,sql FROM sqlite_master WHERE type='trigger' ORDER BY rowid");
  await tx.execAsync('PRAGMA defer_foreign_keys=ON');
  for (const t of triggers) await tx.execAsync('DROP TRIGGER ' + quote(t.name));
  for (const {name} of schema) await tx.execAsync('DELETE FROM ' + quote(name));
  for (const [i,{name,columns}] of schema.entries()) {
    // AUTOINCREMENT populates sqlite_sequence during personal request insertion.
    if (name === 'sqlite_sequence') await tx.execAsync('DELETE FROM sqlite_sequence');
    const sql = `INSERT INTO ${quote(name)} (${columns.map(quote).join(',')}) VALUES (${columns.map(()=>'?').join(',')})`;
    for (const row of image.tables[i].rows) await tx.runAsync(sql,...row);
  }
  for (const t of triggers) await tx.execAsync(t.sql);
  requireValid(JSON.stringify(await snapshot(tx)) === JSON.stringify(image.tables));
}

export async function inspectBackup(text:string, scratch:DB) {
  const image = decode(text);
  requireValid(scratch.databasePath === undefined || scratch.databasePath === ':memory:');
  await transaction(scratch, tx => replace(tx,image));
  const count = (name:string) => image.tables.find(t => t.name === name)!.rows.length;
  return { created:image.created, version:image.version, schema:image.schema, accounts:count('accounts'),
    transactions:count('transactions'), transfers:count('account_transfers'), digest:sha256(text) };
}

export async function restoreBackup(db: DB, text:string, scratch: DB, approvedDigest:string) {
  requireValid(root(db) !== root(scratch) && sha256(text) === approvedDigest);
  await inspectBackup(text,scratch);
  const image = decode(text);
  await transaction(db, tx => replace(tx,image));
}
