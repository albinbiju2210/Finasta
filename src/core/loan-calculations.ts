import { generateLoanSchedule } from './loan-schedule';
import type { LoanTerms } from './loan-calculation-utils';

export { MAX_LOAN_TENURE_MONTHS } from './loan-calculation-utils';
export type { InterestMethod } from './loan-calculation-utils';
export type LoanCalculation = LoanTerms;

export type LoanCalculationResult = {
  monthlyEmiPaise: number;
  totalInterestPaise: number;
  totalPaymentPaise: number;
};

export function calculateLoan(
  loan: LoanCalculation
): LoanCalculationResult {
  const schedule = generateLoanSchedule(loan);
  const totalPaymentPaise = schedule.reduce((sum, row) => sum + row.emiPaise, 0);
  return {
    monthlyEmiPaise: schedule[0].emiPaise,
    totalPaymentPaise,
    totalInterestPaise: totalPaymentPaise - loan.principalPaise,
  };
}
