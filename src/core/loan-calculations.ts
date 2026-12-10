export type InterestMethod = 'reducing' | 'flat';

export type LoanCalculation = {
  principalPaise: number;
  annualInterestRate: number;
  tenureMonths: number;
  interestMethod: InterestMethod;
};

export type LoanCalculationResult = {
  monthlyEmiPaise: number;
  totalInterestPaise: number;
  totalPaymentPaise: number;
};

export function calculateLoan(
  loan: LoanCalculation
): LoanCalculationResult {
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

  let emi: number;

  if (interestMethod === 'reducing') {
    if (monthlyRate === 0) {
      emi = principalPaise / tenureMonths;
    } else {
      const factor = Math.pow(1 + monthlyRate, tenureMonths);

      emi =
        (principalPaise * monthlyRate * factor) /
        (factor - 1);
    }
  } else {
    const totalInterest =
      principalPaise * (annualInterestRate / 100) *
      (tenureMonths / 12);

    emi = (principalPaise + totalInterest) / tenureMonths;
  }

  const monthlyEmiPaise = Math.round(emi);
  const totalPaymentPaise = monthlyEmiPaise * tenureMonths;

  return {
    monthlyEmiPaise,
    totalInterestPaise: totalPaymentPaise - principalPaise,
    totalPaymentPaise,
  };
}
