export type InterestMethod = 'reducing' | 'flat';
export const MAX_LOAN_TENURE_MONTHS = 1200;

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
    !Number.isSafeInteger(loan.tenureMonths) ||
    loan.tenureMonths > MAX_LOAN_TENURE_MONTHS ||
    loan.tenureMonths <= 0 ||
    (loan.interestMethod !== 'reducing' && loan.interestMethod !== 'flat')
  ) {
    throw new Error('Invalid loan details.');
  }
}

function checked(paise: number) {
  if (!Number.isSafeInteger(paise) || paise < 0) {
    throw new Error('Loan result exceeds the supported paise range.');
  }
  return paise;
}

// Preserve the entered decimal rate at half-paise boundaries. Only safe
// integer numbers cross the schedule, persistence and UI boundaries.
function monthlyInterest(rate: number) {
  const [mantissa, exponent = '0'] = String(rate).split('e');
  const decimals = (mantissa.split('.')[1]?.length ?? 0) - Number(exponent);
  const numerator = BigInt(mantissa.replace('.', '')) * BigInt(10) ** BigInt(Math.max(0, -decimals));
  const divisor = BigInt(1200) * BigInt(10) ** BigInt(Math.max(0, decimals));
  return (balance: number, months = 1) => checked(Number(
    (BigInt(balance) * numerator * BigInt(months) + divisor / BigInt(2)) / divisor
  ));
}

export function repaymentTerms(loan: LoanTerms) {
  validateLoanTerms(loan);
  const { principalPaise, tenureMonths, annualInterestRate, interestMethod } = loan;
  const interest = monthlyInterest(annualInterestRate);
  const flat = interestMethod === 'flat';
  const flatTotal = flat ? interest(principalPaise, tenureMonths) : 0;
  const base = Math.floor(flatTotal / tenureMonths);
  const extra = flatTotal % tenureMonths;
  const monthlyRate = annualInterestRate / 1200;
  // The negative exponent avoids overflow and cancellation for long or low-rate loans.
  const regular = flat || monthlyRate === 0
    ? checked(principalPaise + flatTotal) / tenureMonths
    : principalPaise * monthlyRate / -Math.expm1(-tenureMonths * Math.log1p(monthlyRate));
  const emi = checked(Math.round(regular));
  if (!emi) throw new Error('Loan result exceeds the supported paise range.');

  return {
    emi,
    interestFor(opening: number, month: number) {
      return flat ? base + (month <= extra ? 1 : 0) : interest(opening);
    },
  };
}
