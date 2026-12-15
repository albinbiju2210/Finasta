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

const { listCommitmentPaymentHistory } = require(
  '../src/core/commitment-payment-history.ts'
);

function createDatabase() {
  const connection = new DatabaseSync(':memory:');
  connection.exec(`
    CREATE TABLE commitment_payments (
      id TEXT PRIMARY KEY,
      commitment_id TEXT NOT NULL,
      amount_paise INTEGER NOT NULL,
      paid_at TEXT NOT NULL,
      due_date TEXT,
      notes TEXT,
      installment_number INTEGER,
      interest_paid_paise INTEGER NOT NULL DEFAULT 0,
      principal_paid_paise INTEGER NOT NULL DEFAULT 0,
      unapplied_paise INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE commitment_payment_allocations (
      id TEXT PRIMARY KEY,
      payment_id TEXT NOT NULL,
      amount_paise INTEGER NOT NULL
    );
    INSERT INTO commitment_payments (
      id, commitment_id, amount_paise, paid_at, due_date, notes,
      installment_number, interest_paid_paise, principal_paid_paise,
      unapplied_paise, created_at
    ) VALUES
      ('p_old', 'loan_a', 10000, '2026-01-01', '2026-01-02', 'first',
       1, 2000, 8000, 3000, '2026-01-01 10:00:00'),
      ('p_new', 'loan_a', 5000, '2026-02-01', NULL, NULL,
       NULL, 0, 0, 5000, '2026-02-01 10:00:00'),
      ('p_other', 'loan_b', 9000, '2026-03-01', NULL, NULL,
       NULL, 0, 0, 0, '2026-03-01 10:00:00');
    INSERT INTO commitment_payment_allocations VALUES
      ('a1', 'p_new', 2000);
  `);
  return connection;
}

test('lists only the selected commitment payments with later allocation totals', async () => {
  const connection = createDatabase();
  const database = {
    async getAllAsync(sql, ...parameters) {
      return connection.prepare(sql).all(...parameters);
    },
  };

  try {
    const rows = await listCommitmentPaymentHistory(database, 'loan_a');
    assert.deepEqual(rows.map((row) => row.id), ['p_new', 'p_old']);
    assert.equal(rows[0].unapplied_paise, 5000);
    assert.equal(rows[0].manually_allocated_paise, 2000);
    assert.equal(rows[1].interest_paid_paise, 2000);
    assert.equal(rows[1].principal_paid_paise, 8000);
    assert.equal(rows[1].due_date, '2026-01-02');
    assert.equal(
      connection.prepare('SELECT COUNT(*) AS count FROM commitment_payments').get().count,
      3
    );
  } finally {
    connection.close();
  }
});

test('requires a commitment ID for payment history', async () => {
  const connection = createDatabase();
  const database = {
    async getAllAsync(sql, ...parameters) {
      return connection.prepare(sql).all(...parameters);
    },
  };
  try {
    await assert.rejects(listCommitmentPaymentHistory(database, '  '), /Commitment ID/);
  } finally {
    connection.close();
  }
});
