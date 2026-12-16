const fs = require('node:fs');
const ts = require('typescript');
const { DatabaseSync } = require('node:sqlite');
require.extensions['.ts'] = (module, filename) => {
  module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, filename);
};

const { initializeDatabase } = require('../src/core/database/index.ts');
const { migratePersonal } = require('../src/core/database/personal.ts');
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

async function fixture(t,options) {
  const con=new DatabaseSync(':memory:');
  t.after(()=>con.close());
  const db=adapter(con);
  await initializeDatabase(db,options);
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
  await migratePersonal(db);
  return db;
}
module.exports={adapter,fixture,setup,now,date,open,pay};
