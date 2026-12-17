import { requireOpenAllocation } from './closed-spending';
import { advanceDueDate } from './emi-dates';
import type { SQLiteDatabase } from 'expo-sqlite';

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

type PaymentRow = {
  id: string;
  commitment_id: string;
  unapplied_paise: number;
  configuration_json: string;
  commitment_type: string;
  is_active: number;
  frequency: string;
  next_due_date: string | null;
};

type ExistingAllocation = {
  installment_number: number;
  interest_paid_paise: number;
  principal_paid_paise: number;
};

type ExistingPayment = {
  installment_number: number | null;
  interest_paid_paise: number;
  principal_paid_paise: number;
};

type AllocationInput = {
  paymentId: string;
  installmentNumber: number;
  amountPaise: number;
};

function createId(): string {
  return `allocation_${Date.now()}_${Math.random()
    .toString(36)
    .slice(2, 10)}`;
}

export async function allocateUnappliedPayment(
  database: SQLiteDatabase,
  input: AllocationInput
) {
  if (
    !Number.isSafeInteger(input.amountPaise) ||
    input.amountPaise <= 0
  ) {
    throw new Error('Enter a valid allocation amount.');
  }

  if (
    !Number.isSafeInteger(input.installmentNumber) ||
    input.installmentNumber <= 0
  ) {
    throw new Error('Select a valid installment.');
  }

  let result:
    | {
        allocationId: string;
        installmentNumber: number;
        amountPaise: number;
        interestPaidPaise: number;
        principalPaidPaise: number;
        remainingUnappliedPaise: number;
        outstandingPrincipalPaise: number;
        remainingInstallments: number;
      }
    | undefined;

  await database.withTransactionAsync(async () => {
    const payment =
      await database.getFirstAsync<PaymentRow>(
        `SELECT
           cp.id,
           cp.commitment_id,
           cp.unapplied_paise,
           fc.configuration_json,
           fc.commitment_type,
           fc.is_active, fc.frequency, fc.next_due_date
         FROM commitment_payments cp
         INNER JOIN financial_commitments fc
           ON fc.id = cp.commitment_id
         WHERE cp.id = ?`,
        input.paymentId
      );

    if (!payment) {
      throw new Error('Payment record was not found.');
    }

    if (payment.commitment_type !== 'emi') {
      throw new Error('This payment does not belong to an EMI loan.');
    }

    if (payment.is_active !== 1) {
      throw new Error('This EMI commitment is inactive.');
    }

    if (
      !Number.isSafeInteger(payment.unapplied_paise) ||
      payment.unapplied_paise < 0
    ) {
      throw new Error('Payment unapplied balance is invalid.');
    }

    let configuration: LoanConfiguration;

    try {
      configuration = JSON.parse(
        payment.configuration_json || '{}'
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

    const alreadyAllocated =
      await database.getFirstAsync<{ total: number | null }>(
        `SELECT SUM(amount_paise) AS total
         FROM commitment_payment_allocations
         WHERE payment_id = ?`,
        payment.id
      );

    const allocatedPaise = alreadyAllocated?.total ?? 0;

    const remainingUnappliedPaise =
      payment.unapplied_paise - allocatedPaise;

    if (
      !Number.isSafeInteger(remainingUnappliedPaise) ||
      remainingUnappliedPaise < 0
    ) {
      throw new Error('Payment allocation balance is inconsistent.');
    }

    if (input.amountPaise > remainingUnappliedPaise) {
      throw new Error(
        'Allocation exceeds the available unapplied payment.'
      );
    }

    const schedule = generateLoanSchedule({
      principalPaise: loan.principalPaise,
      annualInterestRate: loan.annualInterestRate,
      tenureMonths: loan.tenureMonths,
      interestMethod: loan.interestMethod,
    });

    const installment = schedule.find(
      (row) => row.installment === input.installmentNumber
    );

    if (!installment) {
      throw new Error('Installment was not found.');
    }

    const existingPayments =
      await database.getAllAsync<ExistingPayment>(
        `SELECT
           installment_number,
           interest_paid_paise,
           principal_paid_paise
         FROM commitment_payments
         WHERE commitment_id = ?`,
        payment.commitment_id
      );

    const existingAllocations =
      await database.getAllAsync<ExistingAllocation>(
        `SELECT
           a.installment_number,
           a.interest_paid_paise,
           a.principal_paid_paise
         FROM commitment_payment_allocations a
         INNER JOIN commitment_payments p
           ON p.id = a.payment_id
         WHERE p.commitment_id = ?`,
        payment.commitment_id
      );

    if (!allocationsMatch(schedule, [...existingPayments, ...existingAllocations], loan.outstandingPrincipalPaise)) {
      throw new Error(reviewBalance);
    }

    const paidByInstallment = new Map<
      number,
      { interestPaidPaise: number; principalPaidPaise: number }
    >();

    const addPaidAmount = (
      installmentNumber: number,
      interestPaidPaise: number,
      principalPaidPaise: number
    ) => {
      const current = paidByInstallment.get(installmentNumber) ?? {
        interestPaidPaise: 0,
        principalPaidPaise: 0,
      };

      current.interestPaidPaise += interestPaidPaise;
      current.principalPaidPaise += principalPaidPaise;
      paidByInstallment.set(installmentNumber, current);
    };

    for (const existingPayment of existingPayments) {
      if (existingPayment.installment_number === null) continue;
      addPaidAmount(
        existingPayment.installment_number,
        existingPayment.interest_paid_paise,
        existingPayment.principal_paid_paise
      );
    }

    for (const existingAllocation of existingAllocations) {
      addPaidAmount(
        existingAllocation.installment_number,
        existingAllocation.interest_paid_paise,
        existingAllocation.principal_paid_paise
      );
    }

    const firstUnpaidInstallment = schedule.find((row) => {
      const paid = paidByInstallment.get(row.installment);
      return (
        (paid?.interestPaidPaise ?? 0) < row.interestPaise ||
        (paid?.principalPaidPaise ?? 0) < row.principalPaidPaise
      );
    });

    if (!firstUnpaidInstallment) {
      throw new Error('All loan instalments are already paid.');
    }

    if (input.installmentNumber !== firstUnpaidInstallment.installment) {
      throw new Error(
        `Allocate to instalment ${firstUnpaidInstallment.installment} before a later instalment.`
      );
    }

    const existingInstallmentPayment =
      paidByInstallment.get(input.installmentNumber);
    const interestAlreadyPaid =
      existingInstallmentPayment?.interestPaidPaise ?? 0;
    const principalAlreadyPaid =
      existingInstallmentPayment?.principalPaidPaise ?? 0;

    const interestRemaining = Math.max(
      0,
      installment.interestPaise - interestAlreadyPaid
    );

    const principalRemaining = Math.max(
      0,
      installment.principalPaidPaise - principalAlreadyPaid
    );

    const interestPaidPaise = Math.min(
      input.amountPaise,
      interestRemaining
    );

    const principalPaidPaise = Math.min(
      input.amountPaise - interestPaidPaise,
      principalRemaining
    );

    const unappliedRemainder =
      input.amountPaise -
      interestPaidPaise -
      principalPaidPaise;

    if (unappliedRemainder > 0) {
      throw new Error(
        'Allocation exceeds the remaining installment amount.'
      );
    }

    if (interestPaidPaise > 0) await requireOpenAllocation(database, payment.id);
    const allocationId = createId();

    await database.runAsync(
      `INSERT INTO commitment_payment_allocations (
        id,
        payment_id,
        installment_number,
        amount_paise,
        interest_paid_paise,
        principal_paid_paise
      )
      VALUES (?, ?, ?, ?, ?, ?)`,
      allocationId,
      payment.id,
      input.installmentNumber,
      input.amountPaise,
      interestPaidPaise,
      principalPaidPaise
    );

    const allPayments =
      await database.getAllAsync<ExistingPayment>(
        `SELECT
           installment_number,
           interest_paid_paise,
           principal_paid_paise
         FROM commitment_payments
         WHERE commitment_id = ?`,
        payment.commitment_id
      );

    const allAllocations =
      await database.getAllAsync<{
        installment_number: number;
        interest_paid_paise: number;
        principal_paid_paise: number;
      }>(
        `SELECT
           a.installment_number,
           a.interest_paid_paise,
           a.principal_paid_paise
         FROM commitment_payment_allocations a
         INNER JOIN commitment_payments p
           ON p.id = a.payment_id
         WHERE p.commitment_id = ?`,
        payment.commitment_id
      );

    const completedInstallments = schedule.filter((row) => {
      const paidInterest =
        allPayments
          .filter((p) => p.installment_number === row.installment)
          .reduce((sum, p) => sum + p.interest_paid_paise, 0) +
        allAllocations
          .filter((a) => a.installment_number === row.installment)
          .reduce((sum, a) => sum + a.interest_paid_paise, 0);

      const paidPrincipal =
        allPayments
          .filter((p) => p.installment_number === row.installment)
          .reduce((sum, p) => sum + p.principal_paid_paise, 0) +
        allAllocations
          .filter((a) => a.installment_number === row.installment)
          .reduce((sum, a) => sum + a.principal_paid_paise, 0);

      return (
        paidInterest >= row.interestPaise &&
        paidPrincipal >= row.principalPaidPaise
      );
    }).length;

    const remainingInstallments =
      schedule.length - completedInstallments;

    const outstandingPrincipalPaise =
      loan.outstandingPrincipalPaise - principalPaidPaise;

    checkLoanCompletion(outstandingPrincipalPaise, remainingInstallments);

    // A partial allocation never advances the reminder. Never guess a custom date.
    let nextDue = payment.next_due_date;
    if (remainingInstallments === 0) nextDue = null;
    else if (input.amountPaise === interestRemaining + principalRemaining && nextDue) {
      if (payment.frequency === 'custom') {
        throw new Error('A custom schedule needs an explicit next due date to complete this installment.');
      }
      nextDue = advanceDueDate(nextDue, payment.frequency);
    }

    const updatedConfiguration: LoanConfiguration = {
      ...configuration,
      loan: {
        ...loan,
        outstandingPrincipalPaise,
      },
    };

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
      nextDue,
      payment.commitment_id
    );

    result = {
      allocationId,
      installmentNumber: input.installmentNumber,
      amountPaise: input.amountPaise,
      interestPaidPaise,
      principalPaidPaise,
      remainingUnappliedPaise:
        remainingUnappliedPaise - input.amountPaise,
      outstandingPrincipalPaise,
      remainingInstallments,
    };
  });

  if (!result) {
    throw new Error('Payment allocation could not be saved.');
  }

  return result;
}
