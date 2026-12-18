import { logChange } from './journal';
import { personalEnabled } from './report-source';
import { verifyPostedBalances } from './account-balances';
import { requireOpenSpending } from './closed-spending';
import { advanceDueDate, isValidDateOnly, validateEmiDates } from './emi-dates';
import type { SQLiteDatabase } from 'expo-sqlite';

import { allocateLoanPayment } from './loan-payment';
import { allocationsMatch, checkLoanCompletion, generateLoanSchedule, reviewBalance } from './loan-schedule';
import type { InterestMethod } from './loan-calculations';

type LoanConfiguration = {
  loan?: {
    principalPaise: number;
    outstandingPrincipalPaise: number;
    annualInterestRate: number;
    tenureMonths: number;
    interestMethod: InterestMethod;
  };
};

type CommitmentRow = {
  remaining_installments:number;
  id: string;
  name: string;
  commitment_type: string;
  configuration_json: string;
  total_installments: number | null;
  start_date: string;
  frequency: string;
  next_due_date: string | null;
};

type ExistingPayment = {
  installment_number: number | null;
  interest_paid_paise: number;
  principal_paid_paise: number;
};

type RecordPaymentInput = {
  // A UI review is single-use. Validate it against the ledger inside the write transaction.
  reviewed?: {
    paymentCount: number;
    allocationCount: number;
    installment: number;
    configuration: string;
    due: string | null;
    interest: number;
    principal: number;
    unapplied: number;
  };
  commitmentId: string;
  accountId: string;
  categoryId: string;
  paymentAmountPaise: number;
  paidAt: string;
  dueDate?: string;
  nextDueDate?: string;
  notes?: string;
};

function createId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random()
    .toString(36)
    .slice(2, 10)}`;
}

export async function recordCommitmentPayment(
  database: SQLiteDatabase,
  input: RecordPaymentInput
) {
  const {
    commitmentId,
    accountId,
    categoryId,
    paymentAmountPaise,
    paidAt,
    dueDate,
    notes,
  } = input;

  if (
    !Number.isSafeInteger(paymentAmountPaise) ||
    paymentAmountPaise <= 0
  ) {
    throw new Error('Enter a valid payment amount.');
  }

  if (!paidAt || Number.isNaN(new Date(paidAt).getTime())) {
    throw new Error('Enter a valid payment date.');
  }

  if (dueDate !== undefined && !isValidDateOnly(dueDate)) {
    throw new Error('Enter a valid due date.');
  }

  if (
    input.nextDueDate !== undefined &&
    !isValidDateOnly(input.nextDueDate)
  ) {
    throw new Error('Enter a valid next due date.');
  }

  const transactionId = createId('txn');
  const paymentId = createId('payment');

  let result:
    | {
        transactionId: string;
        paymentId: string;
        installmentNumber: number;
        interestPaidPaise: number;
        principalPaidPaise: number;
        unappliedPaise: number;
        outstandingPrincipalPaise: number;
        remainingInstallments: number;
      }
    | undefined;

  await database.withTransactionAsync(async () => {
    const commitment =
      await database.getFirstAsync<CommitmentRow>(
        `SELECT id, name, commitment_type,
                configuration_json, total_installments, remaining_installments,
                start_date, frequency, next_due_date
         FROM financial_commitments
         WHERE id = ? AND is_active = 1`,
        commitmentId
      );

    if (!commitment) {
      throw new Error('Active commitment not found.');
    }

    validateEmiDates(commitment.start_date, paidAt.slice(0, 10), commitment.next_due_date, input.nextDueDate);

    if (commitment.commitment_type !== 'emi') {
      throw new Error('This commitment is not an EMI loan.');
    }

    const account = await database.getFirstAsync<{ id: string }>(
      'SELECT id FROM accounts WHERE id = ? AND archived_at IS NULL',
      accountId
    );

    if (!account) {
      throw new Error('Selected account was not found or is archived.');
    }

    const category =
      await database.getFirstAsync<{ id: string }>(
        `SELECT id FROM categories
         WHERE id = ? AND type = 'expense'`,
        categoryId
      );

    if (!category) {
      throw new Error('Select a valid expense category.');
    }

    let configuration: LoanConfiguration;

    try {
      configuration = JSON.parse(
        commitment.configuration_json || '{}'
      );
    } catch {
      throw new Error('Loan configuration is invalid.');
    }

    const loan = configuration.loan;

    if (
      !loan ||
      !Number.isSafeInteger(loan.principalPaise) ||
      loan.principalPaise <= 0 ||
      !Number.isSafeInteger(loan.outstandingPrincipalPaise) ||
      loan.outstandingPrincipalPaise < 0
    ) {
      throw new Error('Loan details are incomplete or invalid.');
    }

    const schedule = generateLoanSchedule({
      principalPaise: loan.principalPaise,
      annualInterestRate: loan.annualInterestRate,
      tenureMonths: loan.tenureMonths,
      interestMethod: loan.interestMethod,
    });

    const existingPayments =
      await database.getAllAsync<ExistingPayment>(
        `SELECT installment_number,
                interest_paid_paise,
                principal_paid_paise
         FROM commitment_payments
         WHERE commitment_id = ?`,
        commitmentId
      );

    // Include manual allocations linked to previously recorded payments.
    const existingAllocations =
      await database.getAllAsync<{
        installment_number: number;
        interest_paid_paise: number;
        principal_paid_paise: number;
      }>(
        `SELECT a.installment_number,
                a.interest_paid_paise,
                a.principal_paid_paise
         FROM commitment_payment_allocations a
         INNER JOIN commitment_payments p
           ON p.id = a.payment_id
         WHERE p.commitment_id = ?`,
        commitmentId
      );

    if (!allocationsMatch(schedule, [...existingPayments, ...existingAllocations], loan.outstandingPrincipalPaise)) {
      throw new Error(reviewBalance);
    }

    // Find the first instalment that is not fully paid.
    const allocations = schedule.map((installment) => {
      const payments = existingPayments.filter(
        (payment) =>
          payment.installment_number === installment.installment
      );

      const manualAllocations = existingAllocations.filter(
        (allocation) =>
          allocation.installment_number === installment.installment
      );

      const interestPaid =
        payments.reduce(
          (total, payment) =>
            total + payment.interest_paid_paise,
          0
        ) +
        manualAllocations.reduce(
          (total, allocation) =>
            total + allocation.interest_paid_paise,
          0
        );

      const principalPaid =
        payments.reduce(
          (total, payment) =>
            total + payment.principal_paid_paise,
          0
        ) +
        manualAllocations.reduce(
          (total, allocation) =>
            total + allocation.principal_paid_paise,
          0
        );

      return {
        installment,
        interestPaid,
        principalPaid,
      };
    });

    const nextAllocation = allocations.find(
      ({ installment, interestPaid, principalPaid }) =>
        interestPaid < installment.interestPaise ||
        principalPaid < installment.principalPaidPaise
    );

    if (!nextAllocation) {
      throw new Error('All loan instalments are already paid.');
    }

    const {
      installment,
      interestPaid,
      principalPaid,
    } = nextAllocation;

    const allocation = allocateLoanPayment({
      installment,
      paymentAmountPaise,
      alreadyPaidInterestPaise: interestPaid,
      alreadyPaidPrincipalPaise: principalPaid,
    });

    const review = input.reviewed;
    if (review && (
      existingPayments.length !== review.paymentCount ||
      existingAllocations.length !== review.allocationCount ||
      installment.installment !== review.installment ||
      commitment.configuration_json !== review.configuration ||
      commitment.next_due_date !== review.due ||
      allocation.interestPaidPaise !== review.interest ||
      allocation.principalPaidPaise !== review.principal ||
      allocation.unappliedPaise !== review.unapplied
    )) {
      throw new Error('The loan or payment has changed. Reload and review the latest installment.');
    }

    const completedInstallments = allocations.filter(
      ({ installment: row, interestPaid: oldInterest,
         principalPaid: oldPrincipal }) => {
        const isCurrent = row.installment === installment.installment;

        const totalInterest =
          oldInterest +
          (isCurrent ? allocation.interestPaidPaise : 0);

        const totalPrincipal =
          oldPrincipal +
          (isCurrent ? allocation.principalPaidPaise : 0);

        return (
          totalInterest >= row.interestPaise &&
          totalPrincipal >= row.principalPaidPaise
        );
      }
    ).length;

    const remainingInstallments =
      schedule.length - completedInstallments;

    const currentInstallmentCompleted =
      interestPaid + allocation.interestPaidPaise >=
        installment.interestPaise &&
      principalPaid + allocation.principalPaidPaise >=
        installment.principalPaidPaise;

    let nextDueDate = commitment.next_due_date;

    if (input.nextDueDate && (!currentInstallmentCompleted || !remainingInstallments || commitment.frequency === 'one_time')) {
      throw new Error('This payment cannot advance the due date.');
    }
    if (currentInstallmentCompleted) {
      if (remainingInstallments === 0) {
        nextDueDate = null;
      } else if (commitment.frequency === 'custom') {
        nextDueDate = input.nextDueDate ?? null;

        if (!nextDueDate) {
          throw new Error(
            'Enter the next due date for this custom commitment.'
          );
        }

        if (!isValidDateOnly(nextDueDate)) {
          throw new Error('Enter a valid next due date.');
        }
      } else {
        nextDueDate =
          commitment.frequency === 'one_time' ||
          !commitment.next_due_date
            ? null
            : advanceDueDate(
                commitment.next_due_date,
                commitment.frequency
              );

        if (
          input.nextDueDate &&
          commitment.frequency !== 'one_time'
        ) {
          if (!isValidDateOnly(input.nextDueDate)) {
            throw new Error('Enter a valid next due date.');
          }

          nextDueDate = input.nextDueDate;
        }
      }
    }

    const outstandingPrincipalPaise = loan.outstandingPrincipalPaise - allocation.principalPaidPaise;
    checkLoanCompletion(outstandingPrincipalPaise, remainingInstallments);

    const updatedConfiguration: LoanConfiguration = {
      ...configuration,
      loan: {
        ...loan,
        outstandingPrincipalPaise,
      },
    };

    if (allocation.interestPaidPaise > 0) await requireOpenSpending(database, paidAt);
    // Create the expense transaction.
    await database.runAsync(
      `INSERT INTO transactions
        (id, account_id, category_id, type,
         amount_paise, description, occurred_at)
       VALUES (?, ?, ?, 'expense', ?, ?, ?)`,
      transactionId,
      accountId,
      categoryId,
      paymentAmountPaise,
      `EMI payment - ${commitment.name}`,
      paidAt
    );

    // Create its linked payment record.
    await database.runAsync(
      `INSERT INTO commitment_payments
        (id, commitment_id, transaction_id, amount_paise,
         paid_at, due_date, notes, installment_number,
         interest_paid_paise, principal_paid_paise,
         unapplied_paise)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      paymentId,
      commitmentId,
      transactionId,
      paymentAmountPaise,
      paidAt,
      dueDate ?? null,
      notes?.trim() || null,
      installment.installment,
      allocation.interestPaidPaise,
      allocation.principalPaidPaise,
      allocation.unappliedPaise
    );

    // Update the loan's actual outstanding balance.
    await database.runAsync(
      `UPDATE financial_commitments
       SET configuration_json = ?,
           remaining_installments = ?,
           is_active = ?,
           next_due_date = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      JSON.stringify(updatedConfiguration),
      remainingInstallments,
      remainingInstallments > 0 ? 1 : 0,
      nextDueDate,
      commitmentId
    );

    if(personalEnabled(database))await logChange(database,'emi-state',paymentId,commitment,{
      amount:paymentAmountPaise,principal:outstandingPrincipalPaise,remaining:remainingInstallments,
      due:nextDueDate,allocations:existingAllocations.length
    });
    await verifyPostedBalances(database);
    result = {
      transactionId,
      paymentId,
      installmentNumber: installment.installment,
      interestPaidPaise: allocation.interestPaidPaise,
      principalPaidPaise: allocation.principalPaidPaise,
      unappliedPaise: allocation.unappliedPaise,
      outstandingPrincipalPaise,
      remainingInstallments,
    };
  });

  if (!result) {
    throw new Error('Payment could not be recorded.');
  }

  return result;
}
