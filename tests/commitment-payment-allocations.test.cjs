const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const typescript = require('typescript');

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

const { allocateUnappliedPayment } = require(
  '../src/core/commitment-payment-allocations.ts'
);
const { generateLoanSchedule } = require('../src/core/loan-schedule.ts');

const loan = {
  principalPaise: 15000000,
  outstandingPrincipalPaise: 15000000,
  annualInterestRate: 10,
  tenureMonths: 48,
  interestMethod: 'reducing',
};

const schedule = generateLoanSchedule(loan);

function createDatabaseMock(outstandingPrincipalPaise = schedule[0].closingPrincipalPaise) {
  const payment = {
    id: 'test_payment',
    commitment_id: 'test_loan',
    unapplied_paise: 100000,
    configuration_json: JSON.stringify({ loan: { ...loan, outstandingPrincipalPaise } }),
    commitment_type: 'emi',
    is_active: 1,
  };
  const payments = [
    {
      installment_number: 1,
      interest_paid_paise: schedule[0].interestPaise,
      principal_paid_paise: schedule[0].principalPaidPaise,
    },
  ];
  const allocations = [];
  const writes = [];

  const database = {
    async withTransactionAsync(callback) {
      return callback();
    },

    async getFirstAsync(sql) {
      if (sql.includes('SUM(amount_paise)')) {
        return {
          total: allocations.reduce(
            (sum, allocation) => sum + allocation.amount_paise,
            0
          ),
        };
      }

      return payment;
    },

    async getAllAsync(sql) {
      if (sql.includes('FROM commitment_payments')) {
        return payments;
      }

      if (sql.includes('FROM commitment_payment_allocations')) {
        return allocations;
      }

      throw new Error(`Unexpected query: ${sql}`);
    },

    async runAsync(sql, ...parameters) {
      writes.push(sql);

      if (sql.includes('INSERT INTO commitment_payment_allocations')) {
        allocations.push({
          installment_number: parameters[2],
          amount_paise: parameters[3],
          interest_paid_paise: parameters[4],
          principal_paid_paise: parameters[5],
        });
      }

      return { changes: 1 };
    },
  };

  return { database, allocations, writes };
}

test('rejects a later installment while an earlier one is unpaid', async () => {
  const { database, allocations, writes } = createDatabaseMock();

  await assert.rejects(
    allocateUnappliedPayment(database, {
      paymentId: 'test_payment',
      installmentNumber: 3,
      amountPaise: 1000,
    }),
    /Allocate to instalment 2 before a later instalment/
  );

  assert.equal(allocations.length, 0);
  assert.equal(writes.length, 0);
});

test('allows allocation to the earliest unpaid installment', async () => {
  const { database, allocations, writes } = createDatabaseMock();

  const result = await allocateUnappliedPayment(database, {
    paymentId: 'test_payment',
    installmentNumber: 2,
    amountPaise: 1000,
  });

  assert.equal(result.installmentNumber, 2);
  assert.equal(result.amountPaise, 1000);
  assert.equal(allocations.length, 1);
  assert.equal(writes.length, 2);
});

test('manual allocation rejects stale principal without writing any rows', async () => {
  const { database, writes } = createDatabaseMock(loan.principalPaise);
  await assert.rejects(allocateUnappliedPayment(database, {
    paymentId: 'test_payment', installmentNumber: 2, amountPaise: 1000,
  }), /Review the loan/);
  assert.equal(writes.length, 0);
});
