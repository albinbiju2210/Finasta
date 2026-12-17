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

test('reducing EMI total follows rounded monthly interest and the actual final payment', () => {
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
  assert.equal(calculation.totalInterestPaise, 3261059);
  assert.equal(calculation.totalPaymentPaise, 18261059);
  assert.equal(scheduledInterest, 3261059);
  assert.equal(scheduledPayment, 18261059);
  assert.equal(schedule[0].emiPaise, calculation.monthlyEmiPaise);
  assert.equal(schedule.at(-1).emiPaise, 380426);
  assert.equal(schedule.at(-1).closingPrincipalPaise, 0);
});

test('flat interest is rounded once and final payment retires the full principal', () => {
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
  assert.equal(calculation.totalInterestPaise, 170525);
  assert.equal(calculation.totalPaymentPaise, 1405092);
  assert.equal(scheduledInterest, 170525);
  assert.equal(scheduledPayment, 1405092);
  assert.equal(
    schedule.reduce((sum, row) => sum + row.principalPaidPaise, 0),
    1234567
  );
  assert.equal(schedule[0].interestPaise, 10031);
  assert.equal(schedule.at(-1).closingPrincipalPaise, 0);
});

for (const interestMethod of ['flat', 'reducing']) {
  test(interestMethod + ' interest-free loans settle to the exact principal', () => {
    for (const [principalPaise, tenureMonths, regular, last] of [
      [100000, 3, 33333, 33334],
      [100000, 6, 16667, 16665],
      [100000, 12, 8333, 8337],
      [100001, 3, 33334, 33333],
      [100000, 4, 25000, 25000],
      [100001, 1, 100001, 100001],
    ]) {
      const loan = { principalPaise, annualInterestRate: 0, tenureMonths, interestMethod };
      assert.deepEqual(calculateLoan(loan), {
        monthlyEmiPaise: regular,
        totalPaymentPaise: principalPaise,
        totalInterestPaise: 0,
      });
      const schedule = assertScheduleArithmetic(loan);
      for (const row of schedule) {
        assert.equal(row.interestPaise, 0);
        assert.equal(row.principalPaidPaise, row.installment === tenureMonths ? last : regular);
      }
      assert.equal(schedule.reduce((sum, row) => sum + row.emiPaise, 0), principalPaise);
      assert.equal(schedule.at(-1).closingPrincipalPaise, 0);
    }
  });
}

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

test('loan calculations and schedules reject unrepresentable results', () => {
  const overflowLoan = {
    principalPaise: 100,
    annualInterestRate: Number.MAX_VALUE,
    tenureMonths: 12,
    interestMethod: 'flat',
  };
  const unsafeTenureLoan = {
    principalPaise: 100,
    annualInterestRate: 0,
    tenureMonths: Number.MAX_SAFE_INTEGER + 1,
    interestMethod: 'reducing',
  };
  const impracticalTenureLoan = {
    principalPaise: 2_147_483_648,
    annualInterestRate: 0,
    tenureMonths: 4_294_967_296,
    interestMethod: 'reducing',
  };
  const unsupportedMethodLoan = {
    principalPaise: 100,
    annualInterestRate: 0,
    tenureMonths: 12,
    interestMethod: 'unsupported',
  };

  assert.throws(() => calculateLoan(overflowLoan), /supported paise range/);
  assert.throws(() => generateLoanSchedule(overflowLoan), /supported paise range/);
  assert.throws(() => calculateLoan(unsafeTenureLoan), /Invalid loan details/);
  assert.throws(() => generateLoanSchedule(unsafeTenureLoan), /Invalid loan details/);
  assert.throws(() => calculateLoan(impracticalTenureLoan), /Invalid loan details/);
  assert.throws(() => generateLoanSchedule(impracticalTenureLoan), /Invalid loan details/);
  assert.throws(() => calculateLoan(unsupportedMethodLoan), /Invalid loan details/);
  assert.throws(() => generateLoanSchedule(unsupportedMethodLoan), /Invalid loan details/);
});

test('both interest methods reconcile across 672 loan combinations', () => {
  for (const interestMethod of ['flat', 'reducing'])
    for (const principal of [1000, 5000, 10000, 50000, 100000, 200000, 500000, 1000000])
      for (const annualInterestRate of [8, 9, 10, 11, 12, 15])
        for (const tenureMonths of [6, 12, 18, 24, 36, 48, 60]) {
          const principalPaise = principal * 100;
          const loan = { interestMethod, principalPaise, annualInterestRate, tenureMonths };
          const rows = assertScheduleArithmetic(loan);
          const result = calculateLoan(loan);
          assert.equal(rows.at(-1).closingPrincipalPaise, 0);
          assert.ok(rows.every(r => r.principalPaidPaise >= 0 && r.interestPaise >= 0));
          assert.equal(rows.reduce((n, r) => n + r.principalPaidPaise, 0), principalPaise);
          assert.equal(rows.reduce((n, r) => n + r.emiPaise, 0), result.totalPaymentPaise);
          const expected = interestMethod === 'flat'
            ? Math.round(principalPaise * annualInterestRate * tenureMonths / 1200)
            : rows.reduce((n, r) => n + Math.round(r.openingPrincipalPaise * annualInterestRate / 1200), 0);
          assert.equal(result.totalInterestPaise, expected);
        }
});
