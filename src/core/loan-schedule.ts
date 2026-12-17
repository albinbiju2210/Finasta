import { repaymentTerms, type LoanTerms } from './loan-calculation-utils';

export type LoanScheduleInput = LoanTerms;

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
  const { emi, interestFor } = repaymentTerms(loan);
  const schedule: LoanScheduleRow[] = [];
  let outstanding = loan.principalPaise;
  let total = 0;
  for (let month = 1; month <= loan.tenureMonths; month++) {
    const opening = outstanding;
    const interest = interestFor(opening, month);
    // Only principal absorbs EMI rounding. Never turn a remainder into interest.
    const principalPaid = month === loan.tenureMonths
      ? opening
      : Math.min(opening, emi - interest);
    total += principalPaid + interest;
    if (principalPaid < 0 || !Number.isSafeInteger(total)) {
      throw new Error('Loan result exceeds the supported paise range.');
    }
    outstanding -= principalPaid;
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

export const reviewBalance = 'Recorded payments do not match this schedule. Review the loan before applying more payments.';

export function checkLoanCompletion(outstanding: number, remaining: number) {
  if (!Number.isSafeInteger(outstanding) || outstanding < 0 || (remaining === 0 && outstanding !== 0)) {
    throw new Error(reviewBalance);
  }
}

type Applied = {
  installment_number: number | null;
  interest_paid_paise: number;
  principal_paid_paise: number;
};

// Never reinterpret an older direct or manual allocation under new rounding.
export function allocationsMatch(
  schedule: LoanScheduleRow[], payments: Applied[], outstanding: number
) {
  const remaining = schedule.map(row => ({
    principal: row.principalPaidPaise, interest: row.interestPaise,
  }));
  let balance = schedule[0].openingPrincipalPaise;
  for (const payment of payments) {
    const { installment_number: number, principal_paid_paise: principal, interest_paid_paise: interest } = payment;
    if (!principal && !interest) continue;
    const row = number && remaining[number - 1];
    if (!row || principal < 0 || interest < 0 || principal > row.principal || interest > row.interest) return false;
    row.principal -= principal;
    row.interest -= interest;
    balance -= principal;
  }
  return balance === outstanding;
}
