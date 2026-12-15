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

const { calculateLoan } = require('../src/core/loan-calculations.ts');
const { allocateLoanPayment } = require('../src/core/loan-payment.ts');
const { generateLoanSchedule } = require('../src/core/loan-schedule.ts');

function assertScheduleArithmetic(loan) {
  const schedule = generateLoanSchedule(loan);
  let totalPrincipal = 0;
  let totalInterest = 0;

  assert.equal(schedule.length, loan.tenureMonths);
  assert.equal(schedule[0].openingPrincipalPaise, loan.principalPaise);

  for (let index = 0; index < schedule.length; index += 1) {
    const row = schedule[index];
    assert.equal(
      row.emiPaise,
      row.interestPaise + row.principalPaidPaise
    );
    assert.equal(
      row.closingPrincipalPaise,
      row.openingPrincipalPaise - row.principalPaidPaise
    );

    if (index > 0) {
      assert.equal(
        row.openingPrincipalPaise,
        schedule[index - 1].closingPrincipalPaise
      );
    }

    totalPrincipal += row.principalPaidPaise;
    totalInterest += row.interestPaise;
  }

  assert.equal(
    schedule.reduce((sum, row) => sum + row.emiPaise, 0),
    totalPrincipal + totalInterest
  );

  return schedule;
}

test('reducing loan retains committed EMI and schedule rounding totals', () => {
  const loan = {
    principalPaise: 15000000,
    annualInterestRate: 10,
    tenureMonths: 48,
    interestMethod: 'reducing',
  };
  const schedule = assertScheduleArithmetic(loan);
  const calculation = calculateLoan(loan);
  const scheduledInterest = schedule.reduce(
    (sum, row) => sum + row.interestPaise,
    0
  );
  const scheduledPayment = schedule.reduce(
    (sum, row) => sum + row.emiPaise,
    0
  );

  assert.equal(calculation.monthlyEmiPaise, 380439);
  assert.equal(calculation.totalInterestPaise, 3261072);
  assert.equal(calculation.totalPaymentPaise, 18261072);
  assert.equal(scheduledInterest, 3261059);
  assert.equal(scheduledPayment, 18261059);
  assert.equal(schedule[0].emiPaise, calculation.monthlyEmiPaise);
  assert.equal(schedule.at(-1).emiPaise, 380426);
  assert.equal(schedule.at(-1).closingPrincipalPaise, 0);
});

test('flat loan preserves committed rounding, interest mismatch, and residual principal', () => {
  const loan = {
    principalPaise: 1234567,
    annualInterestRate: 9.75,
    tenureMonths: 17,
    interestMethod: 'flat',
  };
  const schedule = assertScheduleArithmetic(loan);
  const calculation = calculateLoan(loan);
  const scheduledInterest = schedule.reduce(
    (sum, row) => sum + row.interestPaise,
    0
  );
  const scheduledPayment = schedule.reduce(
    (sum, row) => sum + row.emiPaise,
    0
  );

  assert.equal(calculation.monthlyEmiPaise, 82652);
  assert.equal(calculation.totalInterestPaise, 170517);
  assert.equal(calculation.totalPaymentPaise, 1405084);
  assert.equal(scheduledInterest, 170527);
  assert.equal(scheduledPayment, 1405084);
  assert.equal(
    schedule.reduce((sum, row) => sum + row.principalPaidPaise, 0),
    1234557
  );
  assert.equal(schedule[0].interestPaise, 10031);
  assert.equal(schedule.at(-1).closingPrincipalPaise, 10);
});

test('zero-interest loan retains separate rounded calculation and schedule totals', () => {
  const loan = {
    principalPaise: 100001,
    annualInterestRate: 0,
    tenureMonths: 3,
    interestMethod: 'reducing',
  };
  const schedule = assertScheduleArithmetic(loan);
  const calculation = calculateLoan(loan);

  assert.equal(calculation.monthlyEmiPaise, 33334);
  assert.equal(calculation.totalPaymentPaise, 100002);
  assert.equal(calculation.totalInterestPaise, 1);
  assert.equal(schedule.reduce((sum, row) => sum + row.interestPaise, 0), 0);
  assert.equal(
    schedule.reduce((sum, row) => sum + row.emiPaise, 0),
    100001
  );
  assert.deepEqual(
    schedule.map((row) => row.principalPaidPaise),
    [33334, 33334, 33333]
  );
});

test('partial loan payments apply interest before principal and expose overpayment', () => {
  const installment = {
    installment: 1,
    openingPrincipalPaise: 10000,
    emiPaise: 1100,
    interestPaise: 100,
    principalPaidPaise: 1000,
    closingPrincipalPaise: 9000,
  };

  assert.deepEqual(
    allocateLoanPayment({
      installment,
      paymentAmountPaise: 450,
    }),
    {
      interestPaidPaise: 100,
      principalPaidPaise: 350,
      unappliedPaise: 0,
    }
  );

  assert.deepEqual(
    allocateLoanPayment({
      installment,
      paymentAmountPaise: 1200,
    }),
    {
      interestPaidPaise: 100,
      principalPaidPaise: 1000,
      unappliedPaise: 100,
    }
  );
});

test('loan calculations and schedules reject invalid financial inputs', () => {
  const invalidLoan = {
    principalPaise: 0,
    annualInterestRate: 10,
    tenureMonths: 12,
    interestMethod: 'reducing',
  };

  assert.throws(() => calculateLoan(invalidLoan), /Invalid loan details/);
  assert.throws(() => generateLoanSchedule(invalidLoan), /Invalid loan details/);
  assert.throws(
    () =>
      allocateLoanPayment({
        installment: {
          installment: 1,
          openingPrincipalPaise: 100,
          emiPaise: 100,
          interestPaise: 10,
          principalPaidPaise: 90,
          closingPrincipalPaise: 10,
        },
        paymentAmountPaise: -1,
      }),
    /Invalid payment amounts/,
  );
});
