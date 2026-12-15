import type { InterestMethod } from './loan-calculations';

export type LoanTerms = {
  principalPaise: number;
  annualInterestRate: number;
  tenureMonths: number;
  interestMethod: InterestMethod;
};

export function validateLoanTerms(loan: LoanTerms): void {
  if (
    !Number.isSafeInteger(loan.principalPaise) ||
    loan.principalPaise <= 0 ||
    !Number.isFinite(loan.annualInterestRate) ||
    loan.annualInterestRate < 0 ||
    !Number.isInteger(loan.tenureMonths) ||
    loan.tenureMonths <= 0 ||
    (loan.interestMethod !== 'reducing' && loan.interestMethod !== 'flat')
  ) {
    throw new Error('Invalid loan details.');
  }
}

export function calculateScheduledEmiPaise(loan: LoanTerms): number {
  validateLoanTerms(loan);

  const monthlyRate = loan.annualInterestRate / 12 / 100;
  let emi: number;

  if (loan.interestMethod === 'reducing') {
    if (monthlyRate === 0) {
      emi = loan.principalPaise / loan.tenureMonths;
    } else {
      const factor = Math.pow(1 + monthlyRate, loan.tenureMonths);
      emi =
        (loan.principalPaise * monthlyRate * factor) /
        (factor - 1);
    }
  } else {
    const totalInterest = calculateFlatTotalInterestPaise(loan);
    emi =
      (loan.principalPaise + totalInterest) / loan.tenureMonths;
  }

  const emiPaise = Math.round(emi);
  if (!Number.isSafeInteger(emiPaise) || emiPaise <= 0) {
    throw new Error('Loan EMI exceeds the supported amount.');
  }

  return emiPaise;
}

export function calculateFlatTotalInterestPaise(loan: LoanTerms): number {
  const totalInterest = Math.round(
    loan.principalPaise *
      (loan.annualInterestRate / 100) *
      (loan.tenureMonths / 12)
  );

  if (!Number.isSafeInteger(totalInterest) || totalInterest < 0) {
    throw new Error('Loan interest exceeds the supported amount.');
  }

  return totalInterest;
}

export function calculateInstallmentInterestPaise(
  loan: LoanTerms,
  openingPrincipalPaise: number,
  installment: number
): number {
  if (loan.interestMethod === 'reducing') {
    const interest = Math.round(
      openingPrincipalPaise * (loan.annualInterestRate / 12 / 100)
    );

    if (!Number.isSafeInteger(interest) || interest < 0) {
      throw new Error('Loan interest exceeds the supported amount.');
    }

    return interest;
  }

  const totalInterest = calculateFlatTotalInterestPaise(loan);
  const baseInterest = Math.floor(totalInterest / loan.tenureMonths);
  const remainder = totalInterest % loan.tenureMonths;
  return baseInterest + (installment <= remainder ? 1 : 0);
}
