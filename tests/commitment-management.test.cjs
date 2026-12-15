const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const typescript = require('typescript');

let DatabaseSync;
try {
  ({ DatabaseSync } = require('node:sqlite'));
} catch {
  // Skip the SQLite integration case where node:sqlite is unavailable.
}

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

const { setCommitmentActive } = require('../src/core/commitment-management.ts');

if (DatabaseSync) {
  test('deactivate and reactivate preserve the commitment and payment records', async () => {
    const connection = new DatabaseSync(':memory:');
    connection.exec(`
      CREATE TABLE financial_commitments (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        is_active INTEGER NOT NULL,
        configuration_json TEXT NOT NULL,
        updated_at TEXT
      );
      CREATE TABLE commitment_payments (
        id TEXT PRIMARY KEY NOT NULL,
        commitment_id TEXT NOT NULL,
        amount_paise INTEGER NOT NULL
      );
      INSERT INTO financial_commitments
        (id, name, is_active, configuration_json)
        VALUES ('run-unique-commitment', 'Test loan', 1, '{"loan":{"outstandingPrincipalPaise":500}}');
      INSERT INTO commitment_payments (id, commitment_id, amount_paise)
        VALUES ('run-unique-payment', 'run-unique-commitment', 100);
    `);

    const database = {
      async runAsync(sql, ...parameters) {
        return connection.prepare(sql).run(...parameters);
      },
    };

    try {
      await setCommitmentActive(database, 'run-unique-commitment', false);
      assert.equal(
        connection
          .prepare('SELECT is_active FROM financial_commitments WHERE id = ?')
          .get('run-unique-commitment').is_active,
        0
      );
      assert.equal(
        connection
          .prepare('SELECT COUNT(*) AS count FROM commitment_payments WHERE commitment_id = ?')
          .get('run-unique-commitment').count,
        1
      );

      await setCommitmentActive(database, 'run-unique-commitment', true);
      assert.equal(
        connection
          .prepare('SELECT is_active FROM financial_commitments WHERE id = ?')
          .get('run-unique-commitment').is_active,
        1
      );
      assert.equal(
        connection
          .prepare('SELECT configuration_json FROM financial_commitments WHERE id = ?')
          .get('run-unique-commitment').configuration_json,
        '{"loan":{"outstandingPrincipalPaise":500}}'
      );
    } finally {
      connection.close();
    }
  });
} else {
  test.skip('commitment status integration test requires node:sqlite', () => {});
}
