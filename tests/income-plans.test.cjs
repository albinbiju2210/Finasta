const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const typescript = require('typescript');

const { DatabaseSync } = require('node:sqlite');

require.extensions['.ts'] = (module, filename) => {
  const source = fs.readFileSync(filename, 'utf8');
  const { outputText } = typescript.transpileModule(source, {
    compilerOptions: {
      module: typescript.ModuleKind.CommonJS,
      target: typescript.ScriptTarget.ES2022,
    },
  });
  module._compile(outputText, filename);
};

const { createIncomePlan, listIncomePlans, setIncomePlanActive, updateIncomePlan } = require('../src/core/income-plans.ts');

function createTestDatabase() {
  const connection = new DatabaseSync(':memory:');
  connection.exec(`
    CREATE TABLE income_plans (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      income_type TEXT NOT NULL CHECK (income_type IN ('salary','allowance','delivery','freelance','business','investment','other')),
      expected_amount_paise INTEGER NOT NULL CHECK (expected_amount_paise >= 0),
      frequency TEXT NOT NULL CHECK (frequency IN ('daily','weekly','monthly','yearly','irregular')),
      start_date TEXT NOT NULL,
      end_date TEXT,
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
      configuration_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  const database = {
    async getFirstAsync(sql, ...params) { return connection.prepare(sql).get(...params); },
    async getAllAsync(sql, ...params) { return connection.prepare(sql).all(...params); },
    async runAsync(sql, ...params) { return connection.prepare(sql).run(...params); },
  };
  return { connection, database };
}

test('income plans save expected values and can be deactivated without deleting history', async () => {
  const { connection, database } = createTestDatabase();
  try {
    const id = await createIncomePlan(database, {
      name: 'Salary',
      incomeType: 'salary',
      expectedAmountPaise: 8500000,
      frequency: 'monthly',
      startDate: '2026-01-01',
    });
    await setIncomePlanActive(database, id, false);
    let [plan] = await listIncomePlans(database);
    assert.equal(plan.name, 'Salary');
    assert.equal(plan.expected_amount_paise, 8500000);
    assert.equal(plan.frequency, 'monthly');
    assert.equal(plan.is_active, 0);
    await setIncomePlanActive(database, id, true);
    [plan] = await listIncomePlans(database);
    assert.equal(plan.is_active, 1);
  } finally {
    connection.close();
  }
});

test('income plan amount and date validation rejects invalid input', async () => {
  const { connection, database } = createTestDatabase();
  try {
    await assert.rejects(createIncomePlan(database, {
      name: 'Invalid amount',
      incomeType: 'salary',
      expectedAmountPaise: -1,
      frequency: 'monthly',
      startDate: '2026-01-01',
    }), /valid expected amount/);
    await assert.rejects(createIncomePlan(database, {
      name: 'Invalid dates',
      incomeType: 'freelance',
      expectedAmountPaise: 100,
      frequency: 'irregular',
      startDate: '2026-02-31',
    }), /valid start date/);
    assert.equal((await listIncomePlans(database)).length, 0);
  } finally {
    connection.close();
  }
});

test('editing an income plan updates the forecast while preserving its record and active state', async () => {
  const { connection, database } = createTestDatabase();
  try {
    const id = await createIncomePlan(database, {
      name: 'Contract work',
      incomeType: 'freelance',
      expectedAmountPaise: 120000,
      frequency: 'monthly',
      startDate: '2026-02-01',
    });
    await setIncomePlanActive(database, id, false);

    await updateIncomePlan(database, id, {
      name: 'Consulting',
      description: 'Expected only',
      incomeType: 'business',
      expectedAmountPaise: 240000,
      frequency: 'irregular',
      startDate: '2026-03-01',
      endDate: '2026-12-31',
    });

    const [plan] = await listIncomePlans(database);
    assert.equal(plan.id, id);
    assert.equal(plan.name, 'Consulting');
    assert.equal(plan.description, 'Expected only');
    assert.equal(plan.income_type, 'business');
    assert.equal(plan.expected_amount_paise, 240000);
    assert.equal(plan.frequency, 'irregular');
    assert.equal(plan.start_date, '2026-03-01');
    assert.equal(plan.end_date, '2026-12-31');
    assert.equal(plan.is_active, 0);
    assert.equal(connection.prepare('SELECT COUNT(*) AS count FROM income_plans').get().count, 1);
  } finally {
    connection.close();
  }
});

test('income plan edits preserve validation and reject missing records', async () => {
  const { connection, database } = createTestDatabase();
  try {
    await assert.rejects(updateIncomePlan(database, 'missing', {
      name: 'Invalid date order',
      incomeType: 'salary',
      expectedAmountPaise: 100,
      frequency: 'monthly',
      startDate: '2026-05-02',
      endDate: '2026-05-01',
    }), /End date cannot be before/);
    await assert.rejects(updateIncomePlan(database, 'missing', {
      name: 'Missing plan',
      incomeType: 'salary',
      expectedAmountPaise: 100,
      frequency: 'monthly',
      startDate: '2026-05-01',
    }), /Income plan was not found/);
    assert.equal((await listIncomePlans(database)).length, 0);
  } finally {
    connection.close();
  }
});
