const fs = require('node:fs');
const ts = require('typescript');
const { DatabaseSync } = require('node:sqlite');
require.extensions['.ts'] = (module, filename) => {
  module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, filename);
};

const { initializeDatabase } = require('../src/core/database/index.ts');
const { legacy, versions } = require('../src/core/database/legacy-schema.ts');

// Frozen v6 SQL, independent of the current installer. Only synthetic adapters.
async function createV6(db) {
  if (db.databasePath !== undefined) throw Error('Fixture adapter required');
  await db.execAsync('PRAGMA foreign_keys=ON');
  const ddl = Object.values(legacy);
  for (const sql of [...ddl.filter(s=>s.startsWith('CREATE TABLE')), ...ddl.filter(s=>!s.startsWith('CREATE TABLE'))]) {
    await db.execAsync(sql);
  }
  for (let i=0;i<6;i++) await db.runAsync('INSERT INTO schema_migrations(version,name) VALUES (?,?)',i+1,versions[i]);
}
const { todayLocal } = require('../src/core/personal.ts');
function adapter(con) {
  return {

    execAsync: async sql => con.exec(sql),
    runAsync: async (sql, ...args) => con.prepare(sql).run(...args),
    getAllAsync: async (sql, ...args) => con.prepare(sql).all(...args),
    getFirstAsync: async (sql, ...args) => con.prepare(sql).get(...args) ?? null,
    async withTransactionAsync(fn) {
      con.exec('BEGIN');
      try { await fn(); con.exec('COMMIT'); }
      catch (error) { con.exec('ROLLBACK'); throw error; }
    },
  };
}

async function fixture(t) {
  const con=new DatabaseSync(':memory:');
  t.after(()=>con.close());
  const db=adapter(con);
  await createV6(db);
  con.exec("INSERT INTO categories(id,name,type,is_default) VALUES('cat_food','Food','expense',1)");
  con.exec("INSERT INTO accounts(id,name,type) VALUES ('a','A','cash'),('b','B','bank'),('c','C','credit')");
  return db;
}


const now = todayLocal();
const date = '2020-01-15';
const open = (key='A',side='owe') => ({ key,action:'open',side,name:'Demo',account:'a',date,principal:500000,interest:0 });
const pay = (key,version,principal,interest=0,agreement='A') => ({
  key, action:'pay',agreement,version,principal,interest,account:'b',date });
async function setup(t) {
  const db=await fixture(t);
  await initializeDatabase(db);
  return db;
}
module.exports={createV6,adapter,fixture,setup,now,date,open,pay};
