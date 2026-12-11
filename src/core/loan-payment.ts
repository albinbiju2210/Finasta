import type { LoanScheduleRow } from './loan-schedule';

export type LoanPaymentAllocation = {
  interestPaidPaise: number;
  principalPaidPaise: number;
  unappliedPaise: number;
};

export function allocateLoanPayment(input: {
  installment: LoanScheduleRow;
  paymentAmountPaise: number;
  alreadyPaidInterestPaise?: number;
  alreadyPaidPrincipalPaise?: number;
}): LoanPaymentAllocation {
  const {
    installment,
    paymentAmountPaise,
    alreadyPaidInterestPaise = 0,
    alreadyPaidPrincipalPaise = 0,
  } = input;

  const values = [
    paymentAmountPaise,
    alreadyPaidInterestPaise,
    alreadyPaidPrincipalPaise,
  ];

  if (
    values.some(
      (value) => !Number.isSafeInteger(value) || value < 0
    ) ||
    paymentAmountPaise === 0
  ) {
    throw new Error('Invalid payment amounts.');
  }

  if (
    alreadyPaidInterestPaise > installment.interestPaise ||
    alreadyPaidPrincipalPaise > installment.principalPaidPaise
  ) {
    throw new Error('Existing allocations exceed the instalment.');
  }

  const remainingInterest =
    installment.interestPaise - alreadyPaidInterestPaise;

  const remainingPrincipal =
    installment.principalPaidPaise - alreadyPaidPrincipalPaise;

  const interestPaidPaise = Math.min(
    paymentAmountPaise,
    remainingInterest
  );

  const afterInterest =
    paymentAmountPaise - interestPaidPaise;

  const principalPaidPaise = Math.min(
    afterInterest,
    remainingPrincipal
  );

  const unappliedPaise =
    afterInterest - principalPaidPaise;

  return {
    interestPaidPaise,
    principalPaidPaise,
    unappliedPaise,
  };
}
