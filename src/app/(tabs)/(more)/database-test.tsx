import { statement } from '@/core/database/ownership';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  ScrollView,
} from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { calculateLoan } from '@/core/loan-calculations';
import { generateLoanSchedule } from '@/core/loan-schedule';
import { allocateLoanPayment } from '@/core/loan-payment';
import { recordCommitmentPayment } from '@/core/commitment-payments';
import { allocateUnappliedPayment } from '@/core/commitment-payment-allocations';

// Development probes can receive SQLite rows and raw errors. Emit the event only.
const diagnostic = {
  log(event:string,...details:unknown[]){ void details; console.log(event); },
  error(event:string,...details:unknown[]){ void details; console.error(event); },
};

type TemporaryTable =
  | 'accounts'
  | 'transactions'
  | 'financial_commitments'
  | 'commitment_payments'
  | 'commitment_payment_allocations'
  | 'budgets'
  | 'budget_allocations'
  | 'budget_periods'
  | 'budget_period_allocations';

export default function DatabaseTestScreen() {
  const db = useSQLiteContext();
  const [result, setResult] = useState('Testing database...');

  useEffect(() => {
    let active = true;

    async function testDatabase() {
      const testRunId = `${Date.now()}_${Math.random()
        .toString(36)
        .slice(2)}`;
      const testId = `test_${testRunId}_account`;
      const testLoanId = `test_${testRunId}_loan`;
      const cleanupRegistry = new Map<TemporaryTable, Set<string>>();
      const cleanupOrder: TemporaryTable[] = [
        'commitment_payment_allocations',
        'commitment_payments',
        'budget_period_allocations',
        'budget_periods',
        'budget_allocations',
        'financial_commitments',
        'transactions',
        'budgets',
        'accounts',
      ];
      let testFailure: string | null = null;
      let successResult: string | null = null;
      const cleanupFailures: string[] = [];

      const registerTemporaryRecord = (
        table: TemporaryTable,
        id: string
      ) => {
        let ids = cleanupRegistry.get(table);
        if (!ids) {
          ids = new Set<string>();
          cleanupRegistry.set(table, ids);
        }
        ids.add(id);
      };

      const assertTemporaryIdUnused = async (
        table: TemporaryTable,
        id: string
      ) => {
        const existing = await db.getFirstAsync<{ id: string }>(
          `SELECT id FROM ${table} WHERE id = ?`,
          id
        );

        if (existing || cleanupRegistry.get(table)?.has(id)) {
          throw new Error(
            `Temporary ID collision for ${table}: ${id}. No record was changed.`
          );
        }
      };

      const insertTemporaryRecord = async (
        table: TemporaryTable,
        id: string,
        sql: string,
        ...parameters: (string | number | null)[]
      ) => {
        await assertTemporaryIdUnused(table, id);
        await statement(db, sql, ...parameters);
        registerTemporaryRecord(table, id);
      };

      const collisionCheckedDatabase = new Proxy(db, {
        get(target, property) {
          if (property === 'runAsync') {
            return async (
              sql: string,
              ...parameters: (string | number | null)[]
            ) => {
              const insertMatch = /^\s*INSERT\s+INTO\s+([a-z_]+)/i.exec(sql);
              const table = insertMatch?.[1] as TemporaryTable | undefined;
              const temporaryTables: TemporaryTable[] = [
                'accounts',
                'transactions',
                'financial_commitments',
                'commitment_payments',
                'commitment_payment_allocations',
                'budgets',
                'budget_allocations',
                'budget_periods',
                'budget_period_allocations',
              ];

              if (
                table &&
                temporaryTables.includes(table) &&
                typeof parameters[0] === 'string'
              ) {
                await assertTemporaryIdUnused(table, parameters[0]);
              }

              return target.runAsync(sql, ...parameters);
            };
          }

          const value = Reflect.get(target, property, target);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });

      try {
        // Check that the default categories were created.
        const categories = await db.getFirstAsync<{ count: number }>(
          'SELECT COUNT(*) AS count FROM categories'
        );

        // Check that all budget tables were created.
        const budgetTables = await db.getAllAsync<{ name: string }>(
          `SELECT name
           FROM sqlite_master
           WHERE type = 'table'
           AND name IN (
             'budgets',
             'budget_allocations',
             'budget_periods',
             'budget_period_allocations',
             'budget_rules',
             'rule_execution_logs',
             'financial_commitments',
             'commitment_payments',
             'income_plans',
             'income_targets',
             'savings_goals',
             'savings_contributions',
             'app_settings',
             'financial_preferences',
             'change_logs'
           )
           ORDER BY name`
        );

        const migration = await db.getFirstAsync<{
          version: number;
          name: string;
        }>(
          `SELECT version, name
           FROM schema_migrations
           ORDER BY version DESC
           LIMIT 1`
        );

        diagnostic.log('Latest migration:', migration);

        const migration4 = await db.getFirstAsync<{
          version: number;
          name: string;
        }>(
          `SELECT version, name
           FROM schema_migrations
           WHERE version = 4`
        );

        diagnostic.log('MIGRATION 4:', migration4);

        // Verify migration records are not duplicated.
        const migrationCount = await db.getFirstAsync<{
          count: number;
        }>(
          `SELECT COUNT(*) AS count
           FROM schema_migrations
           WHERE version = 1`
        );

        if (migrationCount?.count === 1) {
          console.log('Integrity test passed: migration record is unique.');
        } else {
          diagnostic.error(
            'Migration test failed: unexpected migration count.',
            migrationCount
          );
        }

        // Verify that negative historical budget limits are rejected.
        const negativeLimitTestId = `negative_limit_${testRunId}`;
        const negativeBudgetId = `${negativeLimitTestId}_budget`;
        const negativePeriodId = `${negativeLimitTestId}_period`;
        const negativeAllocationId = `${negativeLimitTestId}_allocation`;

        try {
          // Create a valid temporary budget.
          await insertTemporaryRecord(
            'budgets',
            negativeBudgetId,
            `INSERT INTO budgets
              (id, name, period_type, start_date)
             VALUES (?, ?, ?, ?)`,
            negativeBudgetId,
            'Negative Limit Test Budget',
            'monthly',
            '2026-12-08'
          );

          // Create a valid budget period.
          await insertTemporaryRecord(
            'budget_periods',
            negativePeriodId,
            `INSERT INTO budget_periods
              (id, budget_id, period_start, period_end)
             VALUES (?, ?, ?, ?)`,
            negativePeriodId,
            negativeBudgetId,
            '2026-12-01',
            '2026-12-31'
          );

          let negativeLimitRejected = false;

          try {
            console.log('TEST: About to insert negative historical limit');
            await insertTemporaryRecord(
              'budget_period_allocations',
              negativeAllocationId,
              `INSERT INTO budget_period_allocations
                (id, budget_period_id, allocation_name_snapshot, limit_paise)
               VALUES (?, ?, ?, ?)`,
              negativeAllocationId,
              negativePeriodId,
              'Invalid Negative Allocation',
              -100
            );
          } catch (error) {
            diagnostic.log('TEST: Insert rejected by SQLite:', error);
            negativeLimitRejected = true;
          }
          console.log('TEST: Negative insert attempt finished');

          const invalidAllocation = await db.getFirstAsync<{ id: string }>(
            'SELECT id FROM budget_period_allocations WHERE id = ?',
            negativeAllocationId
          );

          if (invalidAllocation) {
            throw new Error(
              'Invalid negative allocation was stored in the database.'
            );
          }

          if (!negativeLimitRejected) {
            throw new Error(
              'Database did not reject a negative historical budget limit.'
            );
          }

          console.log(
            'Integrity test passed: negative historical budget limit INSERT rejected.'
          );
        } finally {
          // Run-level cleanup owns registered temporary records.
        }

        // Verify that one transaction cannot be linked to two commitment payments.
        const integrityId = `integrity_${testRunId}`;
        const accountId = `${integrityId}_account`;
        const transactionId = `${integrityId}_transaction`;
        const commitmentOneId = `${integrityId}_commitment1`;
        const commitmentTwoId = `${integrityId}_commitment2`;

        let duplicateLinkRejected = false;

        try {
          // Create a temporary account for the test transaction.
          await insertTemporaryRecord(
            'accounts',
            accountId,
            `INSERT INTO accounts (id, name, type, opening_balance_paise)
             VALUES (?, ?, ?, ?)`,
            accountId,
            'Integrity Test Account',
            'cash',
            0
          );

          // Create an expense transaction.
          await insertTemporaryRecord(
            'transactions',
            transactionId,
            `INSERT INTO transactions
              (id, account_id, type, amount_paise, description, occurred_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
            transactionId,
            accountId,
            'expense',
            5000,
            'Integrity test expense',
            new Date().toISOString()
          );

          // Create two temporary commitments.
          for (const [id, name] of [
            [commitmentOneId, 'Integrity Commitment One'],
            [commitmentTwoId, 'Integrity Commitment Two'],
          ]) {
            await insertTemporaryRecord(
              'financial_commitments',
              id,
              `INSERT INTO financial_commitments
                (id, name, commitment_type, amount_paise, frequency, start_date)
               VALUES (?, ?, ?, ?, ?, ?)`,
              id,
              name,
              'other',
              5000,
              'one_time',
              '2026-12-08'
            );
          }

          // Link the transaction to the first commitment.
          await insertTemporaryRecord(
            'commitment_payments',
            `${integrityId}_payment1`,
            `INSERT INTO commitment_payments
              (id, commitment_id, transaction_id, amount_paise, paid_at)
             VALUES (?, ?, ?, ?, ?)`,
            `${integrityId}_payment1`,
            commitmentOneId,
            transactionId,
            5000,
            new Date().toISOString()
          );

          // Attempt to link the same transaction to the second commitment.
          try {
            await insertTemporaryRecord(
              'commitment_payments',
              `${integrityId}_payment2`,
              `INSERT INTO commitment_payments
                (id, commitment_id, transaction_id, amount_paise, paid_at)
               VALUES (?, ?, ?, ?, ?)`,
              `${integrityId}_payment2`,
              commitmentTwoId,
              transactionId,
              5000,
              new Date().toISOString()
            );
          } catch {
            duplicateLinkRejected = true;
          }

          if (!duplicateLinkRejected) {
            throw new Error(
              'Database allowed one transaction to be linked twice.'
            );
          }

          console.log('Integrity test passed: duplicate transaction link rejected.');
        } finally {
          // Run-level cleanup owns registered temporary records.
        }

        // Verify that commitment payment amount must match its expense transaction.
        const mismatchId = `mismatch_${testRunId}`;
        const mismatchAccountId = `${mismatchId}_account`;
        const mismatchTransactionId = `${mismatchId}_transaction`;
        const mismatchCommitmentId = `${mismatchId}_commitment`;

        let mismatchedAmountRejected = false;

        try {
          // Create a temporary account.
          await insertTemporaryRecord(
            'accounts',
            mismatchAccountId,
            `INSERT INTO accounts (id, name, type, opening_balance_paise)
             VALUES (?, ?, ?, ?)`,
            mismatchAccountId,
            'Mismatch Test Account',
            'cash',
            0
          );

          // Create an expense transaction for ₹50.
          await insertTemporaryRecord(
            'transactions',
            mismatchTransactionId,
            `INSERT INTO transactions
              (id, account_id, type, amount_paise, description, occurred_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
            mismatchTransactionId,
            mismatchAccountId,
            'expense',
            5000,
            'Mismatch test expense',
            new Date().toISOString()
          );

          // Create a commitment.
          await insertTemporaryRecord(
            'financial_commitments',
            mismatchCommitmentId,
            `INSERT INTO financial_commitments
              (id, name, commitment_type, amount_paise, frequency, start_date)
             VALUES (?, ?, ?, ?, ?, ?)`,
            mismatchCommitmentId,
            'Mismatch Test Commitment',
            'other',
            5000,
            'one_time',
            '2026-12-08'
          );

          // Try linking the ₹50 transaction to a ₹40 payment.
          try {
            await insertTemporaryRecord(
              'commitment_payments',
              `${mismatchId}_payment`,
              `INSERT INTO commitment_payments
                (id, commitment_id, transaction_id, amount_paise, paid_at)
               VALUES (?, ?, ?, ?, ?)`,
              `${mismatchId}_payment`,
              mismatchCommitmentId,
              mismatchTransactionId,
              4000,
              new Date().toISOString()
            );
          } catch {
            mismatchedAmountRejected = true;
          }

          if (!mismatchedAmountRejected) {
            throw new Error(
              'Database allowed a commitment payment with a mismatched amount.'
            );
          }

          console.log(
            'Integrity test passed: mismatched commitment payment rejected.'
          );
        } finally {
          // Run-level cleanup owns registered temporary records.
        }

        // Verify linked commitment transactions cannot be changed to income.
        const linkedUpdateId = `linked_update_${testRunId}`;
        const linkedAccountId = `${linkedUpdateId}_account`;
        const linkedTransactionId = `${linkedUpdateId}_transaction`;
        const linkedCommitmentId = `${linkedUpdateId}_commitment`;
        const linkedPaymentId = `${linkedUpdateId}_payment`;

        let linkedIncomeUpdateRejected = false;

        try {
          await insertTemporaryRecord(
            'accounts',
            linkedAccountId,
            `INSERT INTO accounts (id, name, type, opening_balance_paise)
             VALUES (?, ?, ?, ?)`,
            linkedAccountId,
            'Linked Update Test Account',
            'cash',
            0
          );

          await insertTemporaryRecord(
            'transactions',
            linkedTransactionId,
            `INSERT INTO transactions
              (id, account_id, type, amount_paise, description, occurred_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
            linkedTransactionId,
            linkedAccountId,
            'expense',
            5000,
            'Linked update test expense',
            new Date().toISOString()
          );

          await insertTemporaryRecord(
            'financial_commitments',
            linkedCommitmentId,
            `INSERT INTO financial_commitments
              (id, name, commitment_type, amount_paise, frequency, start_date)
             VALUES (?, ?, ?, ?, ?, ?)`,
            linkedCommitmentId,
            'Linked Update Test Commitment',
            'other',
            5000,
            'one_time',
            '2026-12-08'
          );

          await insertTemporaryRecord(
            'commitment_payments',
            linkedPaymentId,
            `INSERT INTO commitment_payments
              (id, commitment_id, transaction_id, amount_paise, paid_at)
             VALUES (?, ?, ?, ?, ?)`,
            linkedPaymentId,
            linkedCommitmentId,
            linkedTransactionId,
            5000,
            new Date().toISOString()
          );

          try {
            await statement(db,
              `UPDATE transactions
               SET type = 'income'
               WHERE id = ?`,
              linkedTransactionId
            );
          } catch {
            linkedIncomeUpdateRejected = true;
          }

          if (!linkedIncomeUpdateRejected) {
            throw new Error(
              'Database allowed a linked commitment expense to become income.'
            );
          }

          console.log(
            'Integrity test passed: linked commitment transaction cannot become income.'
          );

          let linkedAmountUpdateRejected = false;

          try {
            await statement(db,
              `UPDATE transactions
               SET amount_paise = ?
               WHERE id = ?`,
              4000,
              linkedTransactionId
            );
          } catch {
            linkedAmountUpdateRejected = true;
          }

          if (!linkedAmountUpdateRejected) {
            throw new Error(
              'Database allowed a linked commitment transaction amount to change.'
            );
          }

          console.log(
            'Integrity test passed: linked commitment transaction amount cannot change.'
          );
        } finally {
          // Run-level cleanup owns registered temporary records.
        }

        // Verify that a budget allocation cannot use a parent from another budget.
        const parentTestId = `parent_${testRunId}`;
        const budgetOneId = `${parentTestId}_budget1`;
        const budgetTwoId = `${parentTestId}_budget2`;
        const parentAllocationId = `${parentTestId}_parent`;
        const childAllocationId = `${parentTestId}_child`;

        let crossBudgetParentRejected = false;

        try {
          // Create two temporary budgets.
          for (const [id, name] of [
            [budgetOneId, 'Parent Test Budget One'],
            [budgetTwoId, 'Parent Test Budget Two'],
          ]) {
            await insertTemporaryRecord(
              'budgets',
              id,
              `INSERT INTO budgets
                (id, name, period_type, start_date)
               VALUES (?, ?, ?, ?)`,
              id,
              name,
              'monthly',
              '2026-12-08'
            );
          }

          // Create a parent allocation in Budget One.
          await insertTemporaryRecord(
            'budget_allocations',
            parentAllocationId,
            `INSERT INTO budget_allocations
              (id, budget_id, name, allocation_type, limit_paise)
             VALUES (?, ?, ?, ?, ?)`,
            parentAllocationId,
            budgetOneId,
            'Parent allocation',
            'overall',
            10000
          );

          // Try to create a child in Budget Two using Budget One's parent.
          try {
            await insertTemporaryRecord(
              'budget_allocations',
              childAllocationId,
              `INSERT INTO budget_allocations
                (id, budget_id, name, allocation_type, limit_paise, parent_allocation_id)
               VALUES (?, ?, ?, ?, ?, ?)`,
              childAllocationId,
              budgetTwoId,
              'Invalid child allocation',
              'overall',
              5000,
              parentAllocationId
            );
          } catch {
            crossBudgetParentRejected = true;
          }

          if (!crossBudgetParentRejected) {
            throw new Error(
              'Database allowed a parent allocation from another budget.'
            );
          }

          console.log(
            'Integrity test passed: cross-budget parent allocation rejected.'
          );
        } finally {
          // Run-level cleanup owns registered temporary records.
        }

        // Verify that an allocation cannot be its own parent.
        const selfTestId = `self_parent_${testRunId}`;
        const selfBudgetId = `${selfTestId}_budget`;
        const selfAllocationId = `${selfTestId}_allocation`;

        let selfParentRejected = false;

        try {
          // Create a temporary budget.
          await insertTemporaryRecord(
            'budgets',
            selfBudgetId,
            `INSERT INTO budgets
              (id, name, period_type, start_date)
             VALUES (?, ?, ?, ?)`,
            selfBudgetId,
            'Self Parent Test Budget',
            'monthly',
            '2026-12-08'
          );

          // Create a valid allocation.
          await insertTemporaryRecord(
            'budget_allocations',
            selfAllocationId,
            `INSERT INTO budget_allocations
              (id, budget_id, name, allocation_type, limit_paise)
             VALUES (?, ?, ?, ?, ?)`,
            selfAllocationId,
            selfBudgetId,
            'Self Parent Test Allocation',
            'overall',
            10000
          );

          // Attempt to make the allocation its own parent.
          try {
            await statement(db,
              `UPDATE budget_allocations
               SET parent_allocation_id = ?
               WHERE id = ?`,
              selfAllocationId,
              selfAllocationId
            );
          } catch {
            selfParentRejected = true;
          }

          if (!selfParentRejected) {
            throw new Error(
              'Database allowed an allocation to be its own parent.'
            );
          }

          console.log(
            'Integrity test passed: self-parent allocation rejected.'
          );
        } finally {
          // Run-level cleanup owns registered temporary records.
        }

        // Verify that UPDATE cannot assign a parent from another budget.
        const updateTestId = `update_parent_${testRunId}`;
        const updateBudgetOneId = `${updateTestId}_budget1`;
        const updateBudgetTwoId = `${updateTestId}_budget2`;
        const updateAllocationOneId = `${updateTestId}_allocation1`;
        const updateAllocationTwoId = `${updateTestId}_allocation2`;

        let invalidParentUpdateRejected = false;

        try {
          // Create two temporary budgets.
          for (const [id, name] of [
            [updateBudgetOneId, 'Update Test Budget One'],
            [updateBudgetTwoId, 'Update Test Budget Two'],
          ]) {
            await insertTemporaryRecord(
              'budgets',
              id,
              `INSERT INTO budgets
                (id, name, period_type, start_date)
               VALUES (?, ?, ?, ?)`,
              id,
              name,
              'monthly',
              '2026-12-08'
            );
          }

          // Create one allocation in each budget.
          await insertTemporaryRecord(
            'budget_allocations',
            updateAllocationOneId,
            `INSERT INTO budget_allocations
              (id, budget_id, name, allocation_type, limit_paise)
             VALUES (?, ?, ?, ?, ?)`,
            updateAllocationOneId,
            updateBudgetOneId,
            'Update Test Allocation One',
            'overall',
            10000
          );

          await insertTemporaryRecord(
            'budget_allocations',
            updateAllocationTwoId,
            `INSERT INTO budget_allocations
              (id, budget_id, name, allocation_type, limit_paise)
             VALUES (?, ?, ?, ?, ?)`,
            updateAllocationTwoId,
            updateBudgetTwoId,
            'Update Test Allocation Two',
            'overall',
            5000
          );

          // Try assigning Budget Two's allocation as Budget One's parent.
          try {
            await statement(db,
              `UPDATE budget_allocations
               SET parent_allocation_id = ?
               WHERE id = ?`,
              updateAllocationTwoId,
              updateAllocationOneId
            );
          } catch {
            invalidParentUpdateRejected = true;
          }

          if (!invalidParentUpdateRejected) {
            throw new Error(
              'Database allowed an invalid cross-budget parent update.'
            );
          }

          console.log(
            'Integrity test passed: cross-budget parent update rejected.'
          );
        } finally {
          // Run-level cleanup owns registered temporary records.
        }

        // Verify that historical budget limits cannot be updated to negative values.
        const historyTestId = `history_limit_${testRunId}`;
        const historyBudgetId = `${historyTestId}_budget`;
        const historyPeriodId = `${historyTestId}_period`;
        const historyAllocationId = `${historyTestId}_allocation`;

        let negativeHistoryUpdateRejected = false;

        try {
          // Create a temporary budget.
          await insertTemporaryRecord(
            'budgets',
            historyBudgetId,
            `INSERT INTO budgets
              (id, name, period_type, start_date)
             VALUES (?, ?, ?, ?)`,
            historyBudgetId,
            'Historical Limit Test Budget',
            'monthly',
            '2026-12-08'
          );

          // Create a budget period.
          await insertTemporaryRecord(
            'budget_periods',
            historyPeriodId,
            `INSERT INTO budget_periods
              (id, budget_id, period_start, period_end)
             VALUES (?, ?, ?, ?)`,
            historyPeriodId,
            historyBudgetId,
            '2026-12-01',
            '2026-12-31'
          );

          // Create a valid historical allocation.
          await insertTemporaryRecord(
            'budget_period_allocations',
            historyAllocationId,
            `INSERT INTO budget_period_allocations
              (id, budget_period_id, allocation_name_snapshot, limit_paise)
             VALUES (?, ?, ?, ?)`,
            historyAllocationId,
            historyPeriodId,
            'Historical Test Allocation',
            10000
          );

          // Attempt to change its limit to a negative amount.
          try {
            await statement(db,
              `UPDATE budget_period_allocations
               SET limit_paise = ?
               WHERE id = ?`,
              -100,
              historyAllocationId
            );
          } catch {
            negativeHistoryUpdateRejected = true;
          }

          if (!negativeHistoryUpdateRejected) {
            throw new Error(
              'Database allowed a negative historical allocation limit update.'
            );
          }

          console.log(
            'Integrity test passed: negative historical limit update rejected.'
          );
        } finally {
          // Run-level cleanup owns registered temporary records.
        }

        // Verify that an allocation cannot become its own parent during UPDATE.
        const selfUpdateId = `self_update_${testRunId}`;
        const selfUpdateBudgetId = `${selfUpdateId}_budget`;

        let selfParentUpdateRejected = false;

        try {
          await insertTemporaryRecord(
            'budgets',
            selfUpdateBudgetId,
            `INSERT INTO budgets (id, name, period_type, start_date)
             VALUES (?, ?, ?, ?)`,
            selfUpdateBudgetId,
            'Self Parent Update Test',
            'monthly',
            '2026-12-08'
          );

          await insertTemporaryRecord(
            'budget_allocations',
            selfUpdateId,
            `INSERT INTO budget_allocations
              (id, budget_id, name, allocation_type, limit_paise)
             VALUES (?, ?, ?, ?, ?)`,
            selfUpdateId,
            selfUpdateBudgetId,
            'Self Parent Test',
            'category',
            10000
          );

          try {
            await statement(db,
              `UPDATE budget_allocations
               SET parent_allocation_id = ?
               WHERE id = ?`,
              selfUpdateId,
              selfUpdateId
            );
          } catch {
            selfParentUpdateRejected = true;
          }

          if (!selfParentUpdateRejected) {
            throw new Error(
              'Database allowed an allocation to become its own parent during UPDATE.'
            );
          }

          console.log(
            'Integrity test passed: self-parent allocation update rejected.'
          );
        } finally {
          // Run-level cleanup owns registered temporary records.
        }

        // Verify that allocation limits cannot be updated to negative values.
        const allocationUpdateId = `allocation_update_${testRunId}`;
        const allocationBudgetId = `${allocationUpdateId}_budget`;

        let negativeAllocationUpdateRejected = false;

        try {
          await insertTemporaryRecord(
            'budgets',
            allocationBudgetId,
            `INSERT INTO budgets (id, name, period_type, start_date)
             VALUES (?, ?, ?, ?)`,
            allocationBudgetId,
            'Allocation Update Test',
            'monthly',
            '2026-12-08'
          );

          await insertTemporaryRecord(
            'budget_allocations',
            allocationUpdateId,
            `INSERT INTO budget_allocations
              (id, budget_id, name, allocation_type, limit_paise)
             VALUES (?, ?, ?, ?, ?)`,
            allocationUpdateId,
            allocationBudgetId,
            'Allocation Update Test',
            'category',
            10000
          );

          try {
            await statement(db,
              `UPDATE budget_allocations
               SET limit_paise = ?
               WHERE id = ?`,
              -100,
              allocationUpdateId
            );
          } catch {
            negativeAllocationUpdateRejected = true;
          }

          if (!negativeAllocationUpdateRejected) {
            throw new Error(
              'Database allowed a negative allocation limit update.'
            );
          }

          console.log(
            'Integrity test passed: negative allocation limit update rejected.'
          );
        } finally {
          // Run-level cleanup owns registered temporary records.
        }

        // Verify that deleting a parent allocation deletes its child.
        const cascadeTestId = `cascade_${testRunId}`;
        const cascadeBudgetId = `${cascadeTestId}_budget`;
        const cascadeParentId = `${cascadeTestId}_parent`;
        const cascadeChildId = `${cascadeTestId}_child`;

        try {
          await insertTemporaryRecord(
            'budgets',
            cascadeBudgetId,
            `INSERT INTO budgets (id, name, period_type, start_date)
             VALUES (?, ?, ?, ?)`,
            cascadeBudgetId,
            'Cascade Delete Test',
            'monthly',
            '2026-12-08'
          );

          await insertTemporaryRecord(
            'budget_allocations',
            cascadeParentId,
            `INSERT INTO budget_allocations
              (id, budget_id, name, allocation_type, limit_paise)
             VALUES (?, ?, ?, ?, ?)`,
            cascadeParentId,
            cascadeBudgetId,
            'Parent allocation',
            'category',
            10000
          );

          await insertTemporaryRecord(
            'budget_allocations',
            cascadeChildId,
            `INSERT INTO budget_allocations
              (id, budget_id, parent_allocation_id, name,
               allocation_type, limit_paise)
             VALUES (?, ?, ?, ?, ?, ?)`,
            cascadeChildId,
            cascadeBudgetId,
            cascadeParentId,
            'Child allocation',
            'subcategory',
            5000
          );

          await statement(db,
            'DELETE FROM budget_allocations WHERE id = ?',
            cascadeParentId
          );

          const remainingChild = await db.getFirstAsync<{ id: string }>(
            'SELECT id FROM budget_allocations WHERE id = ?',
            cascadeChildId
          );

          if (remainingChild) {
            throw new Error('Child allocation was not deleted with its parent.');
          }

          console.log(
            'Integrity test passed: parent deletion cascaded to child allocation.'
          );
        } finally {
          // Run-level cleanup owns registered temporary records.
        }

        // Verify that deleting a budget deletes its allocations.
        const budgetCascadeId = `budget_cascade_${testRunId}`;
        const budgetCascadeAllocationId = `${budgetCascadeId}_allocation`;

        try {
          await insertTemporaryRecord(
            'budgets',
            budgetCascadeId,
            `INSERT INTO budgets (id, name, period_type, start_date)
             VALUES (?, ?, ?, ?)`,
            budgetCascadeId,
            'Budget Cascade Test',
            'monthly',
            '2026-12-08'
          );

          await insertTemporaryRecord(
            'budget_allocations',
            budgetCascadeAllocationId,
            `INSERT INTO budget_allocations
              (id, budget_id, name, allocation_type, limit_paise)
             VALUES (?, ?, ?, ?, ?)`,
            budgetCascadeAllocationId,
            budgetCascadeId,
            'Cascade Test Allocation',
            'category',
            10000
          );

          await statement(db,
            'DELETE FROM budgets WHERE id = ?',
            budgetCascadeId
          );

          const remainingAllocation = await db.getFirstAsync<{ id: string }>(
            'SELECT id FROM budget_allocations WHERE id = ?',
            budgetCascadeAllocationId
          );

          if (remainingAllocation) {
            throw new Error('Allocation remained after its budget was deleted.');
          }

          console.log(
            'Integrity test passed: budget deletion cascaded to allocations.'
          );
        } finally {
          // Run-level cleanup owns registered temporary records.
        }

        const commitmentSchema = await db.getAllAsync<{
          name: string;
          sql: string | null;
        }>(
          `SELECT name, sql
           FROM sqlite_master
           WHERE type = 'table'
           AND name IN (
             'financial_commitments',
             'commitment_payments'
           )
           ORDER BY name`
        );

        diagnostic.log('COMMITMENT SCHEMA:', commitmentSchema);

        // Verify database foreign-key integrity.
        const foreignKeyErrors = await db.getAllAsync<{
          table: string;
          rowid: number;
          parent: string;
          fkid: number;
        }>('PRAGMA foreign_key_check');

        if (foreignKeyErrors.length === 0) {
          console.log('Integrity test passed: foreign-key check clean.');
        } else {
          diagnostic.error('Foreign-key integrity errors:', foreignKeyErrors);
        }

        // Verify SQLite database integrity.
        const integrityResult = await db.getFirstAsync<{
          integrity_check: string;
        }>('PRAGMA integrity_check');

        if (integrityResult?.integrity_check === 'ok') {
          console.log('Integrity test passed: SQLite database is healthy.');
        } else {
          diagnostic.error('SQLite integrity check failed:', integrityResult);
        }

        // Insert a temporary account.
        await insertTemporaryRecord(
          'accounts',
          testId,
          `INSERT INTO accounts
            (id, name, type, opening_balance_paise)
           VALUES (?, ?, ?, ?)`,
          testId,
          'Temporary test account',
          'cash',
          12345
        );

        // Create and verify an isolated loan fixture for payment tests.
        const testLoanConfiguration = {
          loan: {
            principalPaise: 15000000,
            outstandingPrincipalPaise: 15000000,
            annualInterestRate: 10,
            tenureMonths: 48,
            interestMethod: 'reducing' as const,
          },
        };

        await insertTemporaryRecord(
          'financial_commitments',
          testLoanId,
          `INSERT INTO financial_commitments
            (id, name, commitment_type, amount_paise, frequency,
             start_date, next_due_date, total_installments,
             remaining_installments, configuration_json)
           VALUES (?, ?, 'emi', ?, 'monthly', ?, ?, ?, ?, ?)`,
          testLoanId,
          `Temporary test loan ${testRunId}`,
          380439,
          '2026-12-08',
          '2027-01-31',
          48,
          48,
          JSON.stringify(testLoanConfiguration)
        );

        const loanRecord = await db.getFirstAsync<{
          id: string;
          name: string;
          amount_paise: number;
          total_installments: number | null;
          remaining_installments: number | null;
          configuration_json: string;
        }>(
          `SELECT
            id,
            name,
            amount_paise,
            total_installments,
            remaining_installments,
            configuration_json
          FROM financial_commitments
          WHERE id = ?`,
          testLoanId
        );

        diagnostic.log('TEMPORARY LOAN VERIFICATION:', loanRecord);

        // Integration test: record a partial EMI payment safely.
        if (!loanRecord) {
          throw new Error('Temporary test loan was not created.');
        }

        const testAccount = { id: testId };

        const billsCategory = await db.getFirstAsync<{ id: string }>(
          `SELECT id FROM categories
           WHERE name = ? COLLATE NOCASE AND type = 'expense'
           LIMIT 1`,
          'Bills'
        );

        if (!testAccount || !billsCategory) {
          throw new Error('Bills expense category not found.');
        }

        const sourceLoan = await db.getFirstAsync<{
          configuration_json: string;
          start_date: string;
        }>(
          `SELECT configuration_json, start_date
           FROM financial_commitments
           WHERE id = ?`,
          testLoanId
        );

        if (!sourceLoan) {
          throw new Error('Could not load the temporary source loan.');
        }

        const testLoanConfig = JSON.parse(sourceLoan.configuration_json);

        if (!testLoanConfig.loan) {
          throw new Error('Loan configuration is missing.');
        }

        // Reset only the temporary test copy to a fresh loan.
        testLoanConfig.loan.outstandingPrincipalPaise =
          testLoanConfig.loan.principalPaise;

        const freshTestLoanConfig = JSON.stringify(testLoanConfig);

        const serviceTestId = `payment_service_test_${testRunId}`;
        const serviceTestName = `SERVICE TEST ${serviceTestId}`;
        try {
          // Create an isolated copy of the test loan.
          await insertTemporaryRecord(
            'financial_commitments',
            serviceTestId,
            `INSERT INTO financial_commitments
              (id, name, commitment_type, amount_paise,
               frequency, start_date, next_due_date,
               total_installments, remaining_installments,
               configuration_json)
             VALUES (?, ?, 'emi', ?, ?, ?, ?, ?, ?, ?)`,
            serviceTestId,
            serviceTestName,
            380439,
            'monthly',
            sourceLoan.start_date,
            '2027-01-31',
            48,
            48,
            freshTestLoanConfig
          );

          // Record a partial payment of ₹2,000.
          const paymentResult = await recordCommitmentPayment(collisionCheckedDatabase, {
            commitmentId: serviceTestId,
            accountId: testAccount.id,
            categoryId: billsCategory.id,
            paymentAmountPaise: 200000,
            paidAt: new Date().toISOString(),
            notes: 'Temporary payment-service integration test',
          });

          registerTemporaryRecord('transactions', paymentResult.transactionId);
          registerTemporaryRecord(
            'commitment_payments',
            paymentResult.paymentId
          );

          // Verify the allocation.
          if (
            paymentResult.interestPaidPaise !== 125000 ||
            paymentResult.principalPaidPaise !== 75000 ||
            paymentResult.unappliedPaise !== 0 ||
            paymentResult.outstandingPrincipalPaise !== 14925000 ||
            paymentResult.remainingInstallments !== 48
          ) {
            throw new Error(
              `Unexpected payment allocation: ${JSON.stringify(paymentResult)}`
            );
          }

          const firstPaymentDueDate = await db.getFirstAsync<{
            next_due_date: string | null;
          }>(
            `SELECT next_due_date
             FROM financial_commitments
             WHERE id = ?`,
            serviceTestId
          );

          if (firstPaymentDueDate?.next_due_date !== '2027-01-31') {
            throw new Error(
              'Due date changed before the instalment was fully paid.'
            );
          }

          console.log('PARTIAL PAYMENT DUE-DATE TEST PASSED.');

          // Verify that both database records were saved.
          const savedPayment = await db.getFirstAsync<{
            amount_paise: number;
            interest_paid_paise: number;
            principal_paid_paise: number;
            unapplied_paise: number;
          }>(
            `SELECT amount_paise, interest_paid_paise,
                    principal_paid_paise, unapplied_paise
             FROM commitment_payments
             WHERE id = ?`,
            paymentResult.paymentId
          );

          const savedTransaction = await db.getFirstAsync<{
            amount_paise: number;
            type: string;
          }>(
            `SELECT amount_paise, type
             FROM transactions
             WHERE id = ?`,
            paymentResult.transactionId
          );

          if (
            !savedPayment ||
            savedPayment.amount_paise !== 200000 ||
            savedPayment.interest_paid_paise !== 125000 ||
            savedPayment.principal_paid_paise !== 75000 ||
            savedPayment.unapplied_paise !== 0
          ) {
            throw new Error('Saved commitment payment verification failed.');
          }

          if (
            !savedTransaction ||
            savedTransaction.amount_paise !== 200000 ||
            savedTransaction.type !== 'expense'
          ) {
            throw new Error('Saved expense transaction verification failed.');
          }

          // Complete the first instalment with a second partial payment.
          const secondPaymentResult = await recordCommitmentPayment(collisionCheckedDatabase, {
            commitmentId: serviceTestId,
            accountId: testAccount.id,
            categoryId: billsCategory.id,
            paymentAmountPaise: 180439,
            paidAt: new Date().toISOString(),
            notes: 'Temporary second partial-payment integration test',
          });

          registerTemporaryRecord(
            'transactions',
            secondPaymentResult.transactionId
          );
          registerTemporaryRecord(
            'commitment_payments',
            secondPaymentResult.paymentId
          );

          if (
            secondPaymentResult.installmentNumber !== 1 ||
            secondPaymentResult.interestPaidPaise !== 0 ||
            secondPaymentResult.principalPaidPaise !== 180439 ||
            secondPaymentResult.unappliedPaise !== 0 ||
            secondPaymentResult.outstandingPrincipalPaise !== 14744561 ||
            secondPaymentResult.remainingInstallments !== 47
          ) {
            throw new Error(
              `Second partial payment did not complete the first instalment: ${JSON.stringify(secondPaymentResult)}`
            );
          }

          const updatedDueDate = await db.getFirstAsync<{
            next_due_date: string | null;
          }>(
            `SELECT next_due_date
             FROM financial_commitments
             WHERE id = ?`,
            serviceTestId
          );

          if (updatedDueDate?.next_due_date !== '2027-02-28') {
            throw new Error(
              `Monthly due-date advancement failed. Expected 2027-02-28, received ${updatedDueDate?.next_due_date}`
            );
          }

          diagnostic.log(
            'MONTHLY DUE-DATE ADVANCEMENT TEST PASSED:',
            updatedDueDate.next_due_date
          );

          // Verify that a manually supplied monthly due date overrides auto-advancement.
          const overridePaymentResult = await recordCommitmentPayment(collisionCheckedDatabase, {
            commitmentId: serviceTestId,
            accountId: testAccount.id,
            categoryId: billsCategory.id,
            paymentAmountPaise: 380439,
            paidAt: new Date().toISOString(),
            nextDueDate: '2027-03-20',
            notes: 'Temporary monthly due-date override test',
          });

          registerTemporaryRecord(
            'transactions',
            overridePaymentResult.transactionId
          );
          registerTemporaryRecord(
            'commitment_payments',
            overridePaymentResult.paymentId
          );

          const overriddenDueDate = await db.getFirstAsync<{
            next_due_date: string | null;
          }>(
            `SELECT next_due_date
             FROM financial_commitments
             WHERE id = ?`,
            serviceTestId
          );

          if (
            overridePaymentResult.installmentNumber !== 2 ||
            overriddenDueDate?.next_due_date !== '2027-03-20'
          ) {
            throw new Error(
              `Monthly due-date override failed. Received: ${overriddenDueDate?.next_due_date}`
            );
          }

          diagnostic.log(
            'MONTHLY DUE-DATE OVERRIDE TEST PASSED:',
            overriddenDueDate.next_due_date
          );

          diagnostic.log(
            'SECOND PARTIAL PAYMENT TEST PASSED:',
            secondPaymentResult
          );

          diagnostic.log('PAYMENT SERVICE TEST PASSED:', paymentResult);
        } finally {
          // Run-level cleanup owns registered temporary records.
        }

        // Integration test: manually allocate an unapplied EMI payment.
        const manualAllocationTestId = `manual_allocation_test_${testRunId}`;
        const manualAllocationTestName = `MANUAL ALLOCATION TEST ${manualAllocationTestId}`;
        try {
          // Create an isolated EMI commitment with a fresh outstanding balance.
          const manualAllocationConfig = JSON.parse(
            sourceLoan.configuration_json
          );

          manualAllocationConfig.loan.outstandingPrincipalPaise =
            manualAllocationConfig.loan.principalPaise;

          await insertTemporaryRecord(
            'financial_commitments',
            manualAllocationTestId,
            `INSERT INTO financial_commitments
              (id, name, commitment_type, amount_paise,
               frequency, start_date, next_due_date,
               total_installments, remaining_installments,
               configuration_json)
             VALUES (?, ?, 'emi', ?, 'monthly', ?, ?, ?, ?, ?)`,
            manualAllocationTestId,
            manualAllocationTestName,
            380439,
            sourceLoan.start_date,
            '2027-01-31',
            48,
            48,
            JSON.stringify(manualAllocationConfig)
          );

          // Record ₹7,608.78. This covers two full instalments.
          const originalPayment = await recordCommitmentPayment(collisionCheckedDatabase, {
            commitmentId: manualAllocationTestId,
            accountId: testAccount.id,
            categoryId: billsCategory.id,
            paymentAmountPaise: 760878,
            paidAt: new Date().toISOString(),
            notes: 'Manual allocation integration test',
          });

          registerTemporaryRecord(
            'transactions',
            originalPayment.transactionId
          );
          registerTemporaryRecord(
            'commitment_payments',
            originalPayment.paymentId
          );

          if (
            originalPayment.installmentNumber !== 1 ||
            originalPayment.unappliedPaise <= 0
          ) {
            throw new Error(
              `Expected an unapplied balance. Received: ${JSON.stringify(originalPayment)}`
            );
          }

          // Allocate only ₹1,000 first.
          const firstAllocationAmount = 100000;
          let laterInstallmentRejected = false;

          try {
            await allocateUnappliedPayment(collisionCheckedDatabase, {
              paymentId: originalPayment.paymentId,
              installmentNumber: 3,
              amountPaise: 1,
            });
          } catch (error) {
            laterInstallmentRejected = String(error).includes(
              'Allocate to instalment 2 before a later instalment.'
            );
          }

          if (!laterInstallmentRejected) {
            throw new Error(
              'Manual allocation allowed skipping an unpaid instalment.'
            );
          }

          const firstAllocation = await allocateUnappliedPayment(collisionCheckedDatabase, {
            paymentId: originalPayment.paymentId,
            installmentNumber: 2,
            amountPaise: firstAllocationAmount,
          });
          registerTemporaryRecord(
            'commitment_payment_allocations',
            firstAllocation.allocationId
          );

          const expectedRemaining =
            originalPayment.unappliedPaise - firstAllocationAmount;

          if (
            firstAllocation.amountPaise !== firstAllocationAmount ||
            firstAllocation.remainingUnappliedPaise !== expectedRemaining
          ) {
            throw new Error('First partial allocation failed.');
          }

          // Allocate the remaining balance to the same instalment.
          const secondAllocation = await allocateUnappliedPayment(collisionCheckedDatabase, {
            paymentId: originalPayment.paymentId,
            installmentNumber: 2,
            amountPaise: expectedRemaining,
          });
          registerTemporaryRecord(
            'commitment_payment_allocations',
            secondAllocation.allocationId
          );

          if (
            secondAllocation.amountPaise !== expectedRemaining ||
            secondAllocation.remainingUnappliedPaise !== 0
          ) {
            throw new Error('Second partial allocation failed.');
          }

          // Verify that over-allocation is rejected.
          let overAllocationRejected = false;

          try {
            await allocateUnappliedPayment(collisionCheckedDatabase, {
              paymentId: originalPayment.paymentId,
              installmentNumber: 2,
              amountPaise: 1,
            });
          } catch {
            overAllocationRejected = true;
          }

          if (!overAllocationRejected) {
            throw new Error('Over-allocation was not rejected.');
          }

          diagnostic.log('SPLIT EMI ALLOCATION TEST PASSED:', {
            firstAllocationPaise: firstAllocation.amountPaise,
            secondAllocationPaise: secondAllocation.amountPaise,
            remainingUnappliedPaise:
              secondAllocation.remainingUnappliedPaise,
            laterInstallmentRejected,
            overAllocationRejected,
          });

          // Verify the next payment skips the manually completed instalment.
          const followUpPayment = await recordCommitmentPayment(collisionCheckedDatabase, {
            commitmentId: manualAllocationTestId,
            accountId: testAccount.id,
            categoryId: billsCategory.id,
            paymentAmountPaise: 380439,
            paidAt: new Date().toISOString(),
            notes: 'Next instalment regression test',
          });

          registerTemporaryRecord(
            'transactions',
            followUpPayment.transactionId
          );
          registerTemporaryRecord(
            'commitment_payments',
            followUpPayment.paymentId
          );

          if (followUpPayment.installmentNumber !== 3) {
            throw new Error(
              `Expected next payment to select instalment 3, but selected ${followUpPayment.installmentNumber}.`
            );
          }

          diagnostic.log('MANUAL ALLOCATION NEXT-INSTALLMENT TEST PASSED:', {
            manuallyCompletedInstallment: 2,
            nextPaymentInstallment: followUpPayment.installmentNumber,
          });
        } finally {
          // Run-level cleanup owns registered temporary records.
        }

        // Integration test: custom commitment requires a manual next due date.
        const customTestId = `custom_payment_test_${testRunId}`;
        const customTestName = `CUSTOM TEST ${customTestId}`;
        try {
          await insertTemporaryRecord(
            'financial_commitments',
            customTestId,
            `INSERT INTO financial_commitments
              (id, name, commitment_type, amount_paise,
               frequency, start_date, next_due_date,
               total_installments, remaining_installments,
               configuration_json)
             VALUES (?, ?, 'emi', ?, ?, ?, ?, ?, ?, ?)`,
            customTestId,
            customTestName,
            380439,
            'custom',
            sourceLoan.start_date,
            '2027-01-15',
            48,
            48,
            sourceLoan.configuration_json
          );

          // Complete the first instalment using two payments.
          const firstCustomPayment = await recordCommitmentPayment(collisionCheckedDatabase, {
            commitmentId: customTestId,
            accountId: testAccount.id,
            categoryId: billsCategory.id,
            paymentAmountPaise: 200000,
            paidAt: new Date().toISOString(),
          });

          registerTemporaryRecord(
            'transactions',
            firstCustomPayment.transactionId
          );
          registerTemporaryRecord(
            'commitment_payments',
            firstCustomPayment.paymentId
          );

          let missingDateRejected = false;

          try {
            await recordCommitmentPayment(collisionCheckedDatabase, {
              commitmentId: customTestId,
              accountId: testAccount.id,
              categoryId: billsCategory.id,
              paymentAmountPaise: 180439,
              paidAt: new Date().toISOString(),
            });
          } catch (error) {
            missingDateRejected = String(error).includes(
              'Enter the next due date for this custom commitment.'
            );
          }

          if (!missingDateRejected) {
            throw new Error(
              'Custom commitment accepted completion without a next due date.'
            );
          }

          // Confirm the failed payment did not create another transaction.
          const paymentCountAfterRejection = await db.getFirstAsync<{
            count: number;
          }>(
            `SELECT COUNT(*) AS count
             FROM commitment_payments
             WHERE commitment_id = ?`,
            customTestId
          );

          if (paymentCountAfterRejection?.count !== 1) {
            throw new Error(
              'Rejected custom payment was not rolled back correctly.'
            );
          }

          console.log('CUSTOM DUE-DATE REQUIRED TEST PASSED.');

          // Retry with a manually supplied next due date.
          const completedCustomPayment = await recordCommitmentPayment(collisionCheckedDatabase, {
            commitmentId: customTestId,
            accountId: testAccount.id,
            categoryId: billsCategory.id,
            paymentAmountPaise: 180439,
            paidAt: new Date().toISOString(),
            nextDueDate: '2027-02-20',
          });

          registerTemporaryRecord(
            'transactions',
            completedCustomPayment.transactionId
          );
          registerTemporaryRecord(
            'commitment_payments',
            completedCustomPayment.paymentId
          );

          const customDueDate = await db.getFirstAsync<{
            next_due_date: string | null;
          }>(
            `SELECT next_due_date
             FROM financial_commitments
             WHERE id = ?`,
            customTestId
          );

          if (customDueDate?.next_due_date !== '2027-02-20') {
            throw new Error(
              `Custom due-date update failed. Received: ${customDueDate?.next_due_date}`
            );
          }

          diagnostic.log(
            'CUSTOM DUE-DATE MANUAL UPDATE TEST PASSED:',
            customDueDate.next_due_date
          );
        } finally {
          // Run-level cleanup owns registered temporary records.
        }

        // Integration tests: weekly, quarterly and yearly due-date advancement.
        const frequencyTests = [
          {
            frequency: 'weekly',
            currentDate: '2027-01-15',
            expectedDate: '2027-01-22',
          },
          {
            frequency: 'quarterly',
            currentDate: '2027-01-31',
            expectedDate: '2027-04-30',
          },
          {
            frequency: 'yearly',
            currentDate: '2027-02-28',
            expectedDate: '2028-02-28',
          },
        ] as const;

        for (const test of frequencyTests) {
          const frequencyTestId =
            `${test.frequency}_payment_test_${testRunId}`;
          const frequencyTestName = `FREQUENCY TEST ${frequencyTestId}`;

          try {
            await insertTemporaryRecord(
              'financial_commitments',
              frequencyTestId,
              `INSERT INTO financial_commitments
                (id, name, commitment_type, amount_paise,
                 frequency, start_date, next_due_date,
                 total_installments, remaining_installments,
                 configuration_json)
               VALUES (?, ?, 'emi', ?, ?, ?, ?, ?, ?, ?)`,
              frequencyTestId,
              frequencyTestName,
              380439,
              test.frequency,
              sourceLoan.start_date,
              test.currentDate,
              48,
              48,
              sourceLoan.configuration_json
            );

            const paymentResult = await recordCommitmentPayment(collisionCheckedDatabase, {
              commitmentId: frequencyTestId,
              accountId: testAccount.id,
              categoryId: billsCategory.id,
              paymentAmountPaise: 380439,
              paidAt: new Date().toISOString(),
              notes: `Temporary ${test.frequency} advancement test`,
            });

            registerTemporaryRecord(
              'transactions',
              paymentResult.transactionId
            );
            registerTemporaryRecord(
              'commitment_payments',
              paymentResult.paymentId
            );

            const savedDate = await db.getFirstAsync<{
              next_due_date: string | null;
            }>(
              `SELECT next_due_date
               FROM financial_commitments
               WHERE id = ?`,
              frequencyTestId
            );

            if (savedDate?.next_due_date !== test.expectedDate) {
              throw new Error(
                `${test.frequency} advancement failed. Expected ${test.expectedDate}, received ${savedDate?.next_due_date}`
              );
            }

            diagnostic.log(
              `${test.frequency.toUpperCase()} DUE-DATE TEST PASSED:`,
              savedDate.next_due_date
            );
          } finally {
            // Run-level cleanup owns registered temporary records.
          }
        }

        // Test reducing-balance calculation.
        const reducingResult = calculateLoan({
          principalPaise: 15000000,
          annualInterestRate: 10,
          tenureMonths: 48,
          interestMethod: 'reducing',
        });

        // Test flat-interest calculation.
        const flatResult = calculateLoan({
          principalPaise: 15000000,
          annualInterestRate: 10,
          tenureMonths: 48,
          interestMethod: 'flat',
        });

        const reducingSchedule = generateLoanSchedule({
          principalPaise: 15000000,
          annualInterestRate: 10,
          tenureMonths: 48,
          interestMethod: 'reducing',
        });

        const flatSchedule = generateLoanSchedule({
          principalPaise: 15000000,
          annualInterestRate: 10,
          tenureMonths: 48,
          interestMethod: 'flat',
        });

        const flatLastInstallment =
          flatSchedule[flatSchedule.length - 1];

        const flatTotalPrincipal = flatSchedule.reduce(
          (sum, row) => sum + row.principalPaidPaise,
          0
        );

        // Test EMI payment allocation.
        const allocationInstallment = reducingSchedule[0];

        const partialPayment = allocateLoanPayment({
          installment: allocationInstallment,
          paymentAmountPaise: 200000,
        });

        const fullPayment = allocateLoanPayment({
          installment: allocationInstallment,
          paymentAmountPaise: allocationInstallment.emiPaise,
        });

        const excessPayment = allocateLoanPayment({
          installment: allocationInstallment,
          paymentAmountPaise: 500000,
        });

        // Verify partial payment.
        if (
          partialPayment.interestPaidPaise !== 125000 ||
          partialPayment.principalPaidPaise !== 75000 ||
          partialPayment.unappliedPaise !== 0
        ) {
          throw new Error('Partial EMI allocation test failed.');
        }

        // Verify full payment.
        if (
          fullPayment.interestPaidPaise !== allocationInstallment.interestPaise ||
          fullPayment.principalPaidPaise !== allocationInstallment.principalPaidPaise ||
          fullPayment.unappliedPaise !== 0
        ) {
          throw new Error('Full EMI allocation test failed.');
        }

        // Verify excess payment.
        if (
          excessPayment.unappliedPaise !==
          500000 - allocationInstallment.emiPaise
        ) {
          throw new Error('Excess EMI allocation test failed.');
        }

        // Verify a second partial payment completes the instalment.
        const remainingPayment = allocateLoanPayment({
          installment: allocationInstallment,
          paymentAmountPaise:
            allocationInstallment.emiPaise - 200000,
          alreadyPaidInterestPaise: partialPayment.interestPaidPaise,
          alreadyPaidPrincipalPaise: partialPayment.principalPaidPaise,
        });

        if (
          remainingPayment.interestPaidPaise +
            partialPayment.interestPaidPaise !== allocationInstallment.interestPaise ||
          remainingPayment.principalPaidPaise +
            partialPayment.principalPaidPaise !== allocationInstallment.principalPaidPaise
        ) {
          throw new Error('Partial payment completion test failed.');
        }

        console.log('Loan payment allocation tests passed.');

        const firstInstallment = reducingSchedule[0];
        const lastInstallment = reducingSchedule[47];
        const totalPrincipal = reducingSchedule.reduce(
          (sum, row) => sum + row.principalPaidPaise,
          0
        );

        diagnostic.log('REDUCING EMI:', reducingResult);
        diagnostic.log('FLAT EMI:', flatResult);

        // Read the inserted account.
        const account = await db.getFirstAsync<{
          name: string;
          opening_balance_paise: number;
        }>(
          'SELECT name, opening_balance_paise FROM accounts WHERE id = ?',
          testId
        );

        if (!account) {
          throw new Error('Could not read the inserted account.');
        }

        successResult =
          `SUCCESS!\n\nCategories: ${categories?.count ?? 0}` +
              `\nInserted account: ${account.name}` +
              `\nBalance: ₹${(account.opening_balance_paise / 100).toFixed(2)}` +
              `\n\nBudget tables created: ${budgetTables.length}/15` +
              `\n${budgetTables.map((table) => '✓ ' + table.name).join('\n')}` +
              `\n\nLoan verification: ${loanRecord ? 'FOUND' : 'NOT FOUND'}` +
              (loanRecord
                ? `\nName: ${loanRecord.name}` +
                  `\nEMI: ₹${(loanRecord.amount_paise / 100).toFixed(2)}` +
                  `\nTotal installments: ${loanRecord.total_installments}` +
                  `\nRemaining installments: ${loanRecord.remaining_installments}` +
                  `\nConfiguration: ${loanRecord.configuration_json}`
                : '') +
              `\n\nEMI CALCULATION TESTS` +
              `\n\nReducing Balance:` +
              `\nMonthly EMI: ₹${(reducingResult.monthlyEmiPaise / 100).toFixed(2)}` +
              `\nTotal Interest: ₹${(reducingResult.totalInterestPaise / 100).toFixed(2)}` +
              `\nTotal Payment: ₹${(reducingResult.totalPaymentPaise / 100).toFixed(2)}` +
              `\n\nFlat Interest:` +
              `\nMonthly EMI: ₹${(flatResult.monthlyEmiPaise / 100).toFixed(2)}` +
              `\nTotal Interest: ₹${(flatResult.totalInterestPaise / 100).toFixed(2)}` +
              `\nTotal Payment: ₹${(flatResult.totalPaymentPaise / 100).toFixed(2)}` +
              `\n\nAMORTIZATION SCHEDULE TEST` +
              `\n\nEMI PAYMENT ALLOCATION TESTS` +
              `\nPartial payment: Interest ₹${(partialPayment.interestPaidPaise / 100).toFixed(2)}` +
              `, Principal ₹${(partialPayment.principalPaidPaise / 100).toFixed(2)}` +
              `\nFull payment: ₹${(fullPayment.interestPaidPaise / 100).toFixed(2)} interest` +
              `, ₹${(fullPayment.principalPaidPaise / 100).toFixed(2)} principal` +
              `\nExcess unapplied: ₹${(excessPayment.unappliedPaise / 100).toFixed(2)}` +
              `\nPartial completion: ${remainingPayment.unappliedPaise === 0 ? 'PASSED' : 'FAILED'}` +
              `\nTotal installments: ${reducingSchedule.length}` +
              `\nTotal principal paid: ₹${(totalPrincipal / 100).toFixed(2)}` +
              `\n\nFirst installment:` +
              `\nOpening principal: ₹${(firstInstallment.openingPrincipalPaise / 100).toFixed(2)}` +
              `\nEMI: ₹${(firstInstallment.emiPaise / 100).toFixed(2)}` +
              `\nInterest: ₹${(firstInstallment.interestPaise / 100).toFixed(2)}` +
              `\nPrincipal paid: ₹${(firstInstallment.principalPaidPaise / 100).toFixed(2)}` +
              `\nClosing principal: ₹${(firstInstallment.closingPrincipalPaise / 100).toFixed(2)}` +
              `\n\nFinal installment:` +
              `\nEMI: ₹${(lastInstallment.emiPaise / 100).toFixed(2)}` +
              `\nClosing principal: ₹${(lastInstallment.closingPrincipalPaise / 100).toFixed(2)}` +
              `\n\nFLAT INTEREST SCHEDULE TEST` +
              `\nTotal installments: ${flatSchedule.length}` +
              `\nTotal principal paid: ₹${(flatTotalPrincipal / 100).toFixed(2)}` +
              `\n\nFirst installment:` +
              `\nEMI: ₹${(flatSchedule[0].emiPaise / 100).toFixed(2)}` +
              `\nInterest: ₹${(flatSchedule[0].interestPaise / 100).toFixed(2)}` +
              `\nPrincipal paid: ₹${(flatSchedule[0].principalPaidPaise / 100).toFixed(2)}` +
              `\n\nFinal installment:` +
              `\nEMI: ₹${(flatLastInstallment.emiPaise / 100).toFixed(2)}` +
              `\nClosing principal: ₹${(flatLastInstallment.closingPrincipalPaise / 100).toFixed(2)}` +
            '\n\nTemporary test record verified.';
      } catch (error) {
        testFailure = String(error);
      } finally {
        for (const table of cleanupOrder) {
          const ids = cleanupRegistry.get(table);
          if (!ids) continue;

          for (const id of ids) {
            try {
              await statement(db,
                `DELETE FROM ${table} WHERE id = ?`,
                id
              );
            } catch (error) {
              cleanupFailures.push(
                `${table} ${id}: ${String(error)}`
              );
            }
          }
        }
      }

      if (testFailure) {
        diagnostic.error('DATABASE TEST FAILED:', testFailure);
      }

      if (cleanupFailures.length > 0) {
        diagnostic.error('DATABASE TEST CLEANUP FAILED:', cleanupFailures);
      }

      if (active && (testFailure || cleanupFailures.length > 0)) {
        const failures = [
          'DATABASE TEST FAILED',
          testFailure ? `Test failure:\n${testFailure}` : '',
          cleanupFailures.length > 0
            ? `Cleanup failures:\n${cleanupFailures.join('\n')}`
            : '',
        ].filter(Boolean);

        setResult(failures.join('\n\n'));
      } else if (active && successResult) {
        setResult(successResult);
      }
    }

    void testDatabase();

    return () => {
      active = false;
    };
  }, [db]);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>FINASTA Database Test</Text>
      <ActivityIndicator color="#236B4C" />
      <Text style={styles.result}>{result}</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    backgroundColor: '#F5F2EA',
    justifyContent: 'flex-start',
    alignItems: 'center',
    padding: 28,
  },
  title: {
    fontSize: 23,
    fontWeight: '700',
    color: '#172D40',
    marginBottom: 24,
  },
  result: {
    fontSize: 15,
    lineHeight: 25,
    color: '#236B4C',
    marginTop: 24,
    textAlign: 'left',
  },
});
