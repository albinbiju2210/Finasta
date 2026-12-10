import { calculateLoan } from './loan-calculations';
import type { InterestMethod } from './loan-calculations';

export type LoanScheduleInput = {
  principalPaise: number;
  annualInterestRate: number;
  tenureMonths: number;
  interestMethod: InterestMethod;
};

export type LoanScheduleRow = {
  installment: number;
  openingPrincipalPaise: number;
  emiPaise: number;
  interestPaise: number;
  principalPaidPaise: number;
  closingPrincipalPaise: number;
};

export function generateLoanSchedule(
  loan: LoanScheduleInput
): LoanScheduleRow[] {
  const {
    principalPaise,
    annualInterestRate,
    tenureMonths,
    interestMethod,
  } = loan;

  if (
    !Number.isSafeInteger(principalPaise) ||
    principalPaise <= 0 ||
    !Number.isFinite(annualInterestRate) ||
    annualInterestRate < 0 ||
    !Number.isInteger(tenureMonths) ||
    tenureMonths <= 0
  ) {
    throw new Error('Invalid loan details.');
  }

  const monthlyRate = annualInterestRate / 12 / 100;

  const schedule: LoanScheduleRow[] = [];

  const reducingEmi =
    interestMethod === 'reducing'
      ? calculateLoan({
          principalPaise,
          annualInterestRate,
          tenureMonths,
          interestMethod,
        }).monthlyEmiPaise
      : 0;

  let outstanding = principalPaise;

  const flatTotalInterest = Math.round(
    principalPaise *
      (annualInterestRate / 100) *
      (tenureMonths / 12)
  );

  const flatEmi = Math.round(
    (principalPaise + flatTotalInterest) / tenureMonths
  );

  for (let month = 1; month <= tenureMonths; month++) {
    const opening = outstanding;

    const interest =
      interestMethod === 'reducing'
        ? Math.round(opening * monthlyRate)
        : Math.round(flatTotalInterest / tenureMonths);

    const emi = interestMethod === 'reducing'
      ? reducingEmi
      : flatEmi;

    const principalPaid = Math.min(
      outstanding,
      emi - interest
    );

    outstanding = Math.max(
      0,
      outstanding - principalPaid
    );

    schedule.push({
      installment: month,
      openingPrincipalPaise: opening,
      emiPaise: principalPaid + interest,
      interestPaise: interest,
      principalPaidPaise: principalPaid,
      closingPrincipalPaise: outstanding,
    });
  }

  return schedule;
}