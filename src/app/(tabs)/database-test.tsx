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

export default function DatabaseTestScreen() {
  const db = useSQLiteContext();
  const [result, setResult] = useState('Testing database...');

  useEffect(() => {
    let active = true;

    async function testDatabase() {
      const testId = `test_${Date.now()}`;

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

        console.log('Latest migration:', migration);

        const migration4 = await db.getFirstAsync<{
          version: number;
          name: string;
        }>(
          `SELECT version, name
           FROM schema_migrations
           WHERE version = 4`
        );

        console.log('MIGRATION 4:', migration4);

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
          console.error(
            'Migration test failed: unexpected migration count.',
            migrationCount
          );
        }

        // Verify that negative historical budget limits are rejected.
        const negativeLimitTestId = `negative_limit_${Date.now()}`;
        const negativeBudgetId = `${negativeLimitTestId}_budget`;
        const negativePeriodId = `${negativeLimitTestId}_period`;
        const negativeAllocationId = `${negativeLimitTestId}_allocation`;

        try {
          // Create a valid temporary budget.
          await db.runAsync(
            `INSERT INTO budgets
              (id, name, period_type, start_date)
             VALUES (?, ?, ?, ?)`,
            negativeBudgetId,
            'Negative Limit Test Budget',
            'monthly',
            '2026-12-08'
          );

          // Create a valid budget period.
          await db.runAsync(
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
            await db.runAsync(
              `INSERT INTO budget_period_allocations
                (id, budget_period_id, allocation_name_snapshot, limit_paise)
               VALUES (?, ?, ?, ?)`,
              negativeAllocationId,
              negativePeriodId,
              'Invalid Negative Allocation',
              -100
            );
          } catch (error) {
            console.log('TEST: Insert rejected by SQLite:', error);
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
          console.log('TEST: Starting cleanup');
          await db.runAsync(
            'DELETE FROM budget_period_allocations WHERE id = ?',
            negativeAllocationId
          );

          await db.runAsync(
            'DELETE FROM budget_periods WHERE id = ?',
            negativePeriodId
          );

          await db.runAsync(
            'DELETE FROM budgets WHERE id = ?',
            negativeBudgetId
          );
        }

        // Verify that one transaction cannot be linked to two commitment payments.
        const integrityId = `integrity_${Date.now()}`;
        const accountId = `${integrityId}_account`;
        const transactionId = `${integrityId}_transaction`;
        const commitmentOneId = `${integrityId}_commitment1`;
        const commitmentTwoId = `${integrityId}_commitment2`;

        let duplicateLinkRejected = false;

        try {
          // Create a temporary account for the test transaction.
          await db.runAsync(
            `INSERT INTO accounts (id, name, type, opening_balance_paise)
             VALUES (?, ?, ?, ?)`,
            accountId,
            'Integrity Test Account',
            'cash',
            0
          );

          // Create an expense transaction.
          await db.runAsync(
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
            await db.runAsync(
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
          await db.runAsync(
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
            await db.runAsync(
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
          // Clean up all temporary test records.
          await db.runAsync(
            'DELETE FROM commitment_payments WHERE commitment_id IN (?, ?)',
            commitmentOneId,
            commitmentTwoId
          );
          await db.runAsync(
            'DELETE FROM transactions WHERE id = ?',
            transactionId
          );
          await db.runAsync(
            'DELETE FROM financial_commitments WHERE id IN (?, ?)',
            commitmentOneId,
            commitmentTwoId
          );
          await db.runAsync(
            'DELETE FROM accounts WHERE id = ?',
            accountId
          );
        }

        // Verify that commitment payment amount must match its expense transaction.
        const mismatchId = `mismatch_${Date.now()}`;
        const mismatchAccountId = `${mismatchId}_account`;
        const mismatchTransactionId = `${mismatchId}_transaction`;
        const mismatchCommitmentId = `${mismatchId}_commitment`;

        let mismatchedAmountRejected = false;

        try {
          // Create a temporary account.
          await db.runAsync(
            `INSERT INTO accounts (id, name, type, opening_balance_paise)
             VALUES (?, ?, ?, ?)`,
            mismatchAccountId,
            'Mismatch Test Account',
            'cash',
            0
          );

          // Create an expense transaction for ₹50.
          await db.runAsync(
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
          await db.runAsync(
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
            await db.runAsync(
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
          // Remove temporary test records.
          await db.runAsync(
            'DELETE FROM commitment_payments WHERE commitment_id = ?',
            mismatchCommitmentId
          );
          await db.runAsync(
            'DELETE FROM transactions WHERE id = ?',
            mismatchTransactionId
          );
          await db.runAsync(
            'DELETE FROM financial_commitments WHERE id = ?',
            mismatchCommitmentId
          );
          await db.runAsync(
            'DELETE FROM accounts WHERE id = ?',
            mismatchAccountId
          );
        }

        // Verify linked commitment transactions cannot be changed to income.
        const linkedUpdateId = `linked_update_${Date.now()}`;
        const linkedAccountId = `${linkedUpdateId}_account`;
        const linkedTransactionId = `${linkedUpdateId}_transaction`;
        const linkedCommitmentId = `${linkedUpdateId}_commitment`;
        const linkedPaymentId = `${linkedUpdateId}_payment`;

        let linkedIncomeUpdateRejected = false;

        try {
          await db.runAsync(
            `INSERT INTO accounts (id, name, type, opening_balance_paise)
             VALUES (?, ?, ?, ?)`,
            linkedAccountId,
            'Linked Update Test Account',
            'cash',
            0
          );

          await db.runAsync(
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

          await db.runAsync(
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

          await db.runAsync(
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
            await db.runAsync(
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
            await db.runAsync(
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
          await db.runAsync(
            'DELETE FROM commitment_payments WHERE id = ?',
            linkedPaymentId
          );

          await db.runAsync(
            'DELETE FROM transactions WHERE id = ?',
            linkedTransactionId
          );

          await db.runAsync(
            'DELETE FROM financial_commitments WHERE id = ?',
            linkedCommitmentId
          );

          await db.runAsync(
            'DELETE FROM accounts WHERE id = ?',
            linkedAccountId
          );
        }

        // Verify that a budget allocation cannot use a parent from another budget.
        const parentTestId = `parent_${Date.now()}`;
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
            await db.runAsync(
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
          await db.runAsync(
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
            await db.runAsync(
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
          // Clean up temporary allocations and budgets.
          await db.runAsync(
            'DELETE FROM budget_allocations WHERE id IN (?, ?)',
            parentAllocationId,
            childAllocationId
          );

          await db.runAsync(
            'DELETE FROM budgets WHERE id IN (?, ?)',
            budgetOneId,
            budgetTwoId
          );
        }

        // Verify that an allocation cannot be its own parent.
        const selfTestId = `self_parent_${Date.now()}`;
        const selfBudgetId = `${selfTestId}_budget`;
        const selfAllocationId = `${selfTestId}_allocation`;

        let selfParentRejected = false;

        try {
          // Create a temporary budget.
          await db.runAsync(
            `INSERT INTO budgets
              (id, name, period_type, start_date)
             VALUES (?, ?, ?, ?)`,
            selfBudgetId,
            'Self Parent Test Budget',
            'monthly',
            '2026-12-08'
          );

          // Create a valid allocation.
          await db.runAsync(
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
            await db.runAsync(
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
          await db.runAsync(
            'DELETE FROM budget_allocations WHERE id = ?',
            selfAllocationId
          );

          await db.runAsync(
            'DELETE FROM budgets WHERE id = ?',
            selfBudgetId
          );
        }

        // Verify that UPDATE cannot assign a parent from another budget.
        const updateTestId = `update_parent_${Date.now()}`;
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
            await db.runAsync(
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
          await db.runAsync(
            `INSERT INTO budget_allocations
              (id, budget_id, name, allocation_type, limit_paise)
             VALUES (?, ?, ?, ?, ?)`,
            updateAllocationOneId,
            updateBudgetOneId,
            'Update Test Allocation One',
            'overall',
            10000
          );

          await db.runAsync(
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
            await db.runAsync(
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
          await db.runAsync(
            'DELETE FROM budget_allocations WHERE id IN (?, ?)',
            updateAllocationOneId,
            updateAllocationTwoId
          );

          await db.runAsync(
            'DELETE FROM budgets WHERE id IN (?, ?)',
            updateBudgetOneId,
            updateBudgetTwoId
          );
        }

        // Verify that historical budget limits cannot be updated to negative values.
        const historyTestId = `history_limit_${Date.now()}`;
        const historyBudgetId = `${historyTestId}_budget`;
        const historyPeriodId = `${historyTestId}_period`;
        const historyAllocationId = `${historyTestId}_allocation`;

        let negativeHistoryUpdateRejected = false;

        try {
          // Create a temporary budget.
          await db.runAsync(
            `INSERT INTO budgets
              (id, name, period_type, start_date)
             VALUES (?, ?, ?, ?)`,
            historyBudgetId,
            'Historical Limit Test Budget',
            'monthly',
            '2026-12-08'
          );

          // Create a budget period.
          await db.runAsync(
            `INSERT INTO budget_periods
              (id, budget_id, period_start, period_end)
             VALUES (?, ?, ?, ?)`,
            historyPeriodId,
            historyBudgetId,
            '2026-12-01',
            '2026-12-31'
          );

          // Create a valid historical allocation.
          await db.runAsync(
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
            await db.runAsync(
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
          await db.runAsync(
            'DELETE FROM budget_period_allocations WHERE id = ?',
            historyAllocationId
          );

          await db.runAsync(
            'DELETE FROM budget_periods WHERE id = ?',
            historyPeriodId
          );

          await db.runAsync(
            'DELETE FROM budgets WHERE id = ?',
            historyBudgetId
          );
        }

        // Verify that an allocation cannot become its own parent during UPDATE.
        const selfUpdateId = `self_update_${Date.now()}`;
        const selfUpdateBudgetId = `${selfUpdateId}_budget`;

        let selfParentUpdateRejected = false;

        try {
          await db.runAsync(
            `INSERT INTO budgets (id, name, period_type, start_date)
             VALUES (?, ?, ?, ?)`,
            selfUpdateBudgetId,
            'Self Parent Update Test',
            'monthly',
            '2026-12-08'
          );

          await db.runAsync(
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
            await db.runAsync(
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
          await db.runAsync(
            'DELETE FROM budgets WHERE id = ?',
            selfUpdateBudgetId
          );
        }

        // Verify that allocation limits cannot be updated to negative values.
        const allocationUpdateId = `allocation_update_${Date.now()}`;
        const allocationBudgetId = `${allocationUpdateId}_budget`;

        let negativeAllocationUpdateRejected = false;

        try {
          await db.runAsync(
            `INSERT INTO budgets (id, name, period_type, start_date)
             VALUES (?, ?, ?, ?)`,
            allocationBudgetId,
            'Allocation Update Test',
            'monthly',
            '2026-12-08'
          );

          await db.runAsync(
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
            await db.runAsync(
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
          await db.runAsync(
            'DELETE FROM budgets WHERE id = ?',
            allocationBudgetId
          );
        }

        // Verify that deleting a parent allocation deletes its child.
        const cascadeTestId = `cascade_${Date.now()}`;
        const cascadeBudgetId = `${cascadeTestId}_budget`;
        const cascadeParentId = `${cascadeTestId}_parent`;
        const cascadeChildId = `${cascadeTestId}_child`;

        try {
          await db.runAsync(
            `INSERT INTO budgets (id, name, period_type, start_date)
             VALUES (?, ?, ?, ?)`,
            cascadeBudgetId,
            'Cascade Delete Test',
            'monthly',
            '2026-12-08'
          );

          await db.runAsync(
            `INSERT INTO budget_allocations
              (id, budget_id, name, allocation_type, limit_paise)
             VALUES (?, ?, ?, ?, ?)`,
            cascadeParentId,
            cascadeBudgetId,
            'Parent allocation',
            'category',
            10000
          );

          await db.runAsync(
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

          await db.runAsync(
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
          await db.runAsync(
            'DELETE FROM budgets WHERE id = ?',
            cascadeBudgetId
          );
        }

        // Verify that deleting a budget deletes its allocations.
        const budgetCascadeId = `budget_cascade_${Date.now()}`;
        const budgetCascadeAllocationId = `${budgetCascadeId}_allocation`;

        try {
          await db.runAsync(
            `INSERT INTO budgets (id, name, period_type, start_date)
             VALUES (?, ?, ?, ?)`,
            budgetCascadeId,
            'Budget Cascade Test',
            'monthly',
            '2026-12-08'
          );

          await db.runAsync(
            `INSERT INTO budget_allocations
              (id, budget_id, name, allocation_type, limit_paise)
             VALUES (?, ?, ?, ?, ?)`,
            budgetCascadeAllocationId,
            budgetCascadeId,
            'Cascade Test Allocation',
            'category',
            10000
          );

          await db.runAsync(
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
          await db.runAsync(
            'DELETE FROM budgets WHERE id = ?',
            budgetCascadeId
          );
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

        console.log('COMMITMENT SCHEMA:', commitmentSchema);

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
          console.error('Foreign-key integrity errors:', foreignKeyErrors);
        }

        // Verify SQLite database integrity.
        const integrityResult = await db.getFirstAsync<{
          integrity_check: string;
        }>('PRAGMA integrity_check');

        if (integrityResult?.integrity_check === 'ok') {
          console.log('Integrity test passed: SQLite database is healthy.');
        } else {
          console.error('SQLite integrity check failed:', integrityResult);
        }

        // Insert a temporary account.
        await db.runAsync(
          `INSERT INTO accounts
            (id, name, type, opening_balance_paise)
           VALUES (?, ?, ?, ?)`,
          testId,
          'Temporary test account',
          'cash',
          12345
        );

        // Verify saved loan configuration.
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
          WHERE name = ?
          ORDER BY created_at DESC
          LIMIT 1`,
          'test bike loan'
        );

        console.log('LOAN VERIFICATION:', loanRecord);

        // Read-only diagnostic: inspect actual payments for Test Bike Loan.
        if (loanRecord) {
          const paymentLedger = await db.getAllAsync<{
            installment_number: number | null;
            amount_paise: number;
            interest_paid_paise: number | null;
            principal_paid_paise: number | null;
            unapplied_paise: number | null;
            transaction_id: string | null;
          }>(
            `SELECT
               installment_number,
               amount_paise,
               interest_paid_paise,
               principal_paid_paise,
               unapplied_paise,
               transaction_id
             FROM commitment_payments
             WHERE commitment_id = ?
             ORDER BY created_at`,
            loanRecord.id
          );

          console.log('TEST BIKE LOAN PAYMENT LEDGER:', paymentLedger);
        }

        // Integration test: record a partial EMI payment safely.
        if (!loanRecord) {
          throw new Error('Test Bike Loan not found.');
        }

        const testAccount = await db.getFirstAsync<{ id: string }>(
          `SELECT id FROM accounts
           WHERE name = ? COLLATE NOCASE
           LIMIT 1`,
          'test'
        );

        const billsCategory = await db.getFirstAsync<{ id: string }>(
          `SELECT id FROM categories
           WHERE name = ? COLLATE NOCASE AND type = 'expense'
           LIMIT 1`,
          'Bills'
        );

        if (!testAccount || !billsCategory) {
          throw new Error('Test account or Bills category not found.');
        }

        const sourceLoan = await db.getFirstAsync<{
          configuration_json: string;
          frequency: string;
          start_date: string;
        }>(
          `SELECT configuration_json, frequency, start_date
           FROM financial_commitments
           WHERE id = ?`,
          loanRecord.id
        );

        if (!sourceLoan) {
          throw new Error('Could not load the source loan.');
        }

        const testLoanConfig = JSON.parse(sourceLoan.configuration_json);

        if (!testLoanConfig.loan) {
          throw new Error('Loan configuration is missing.');
        }

        // Reset only the temporary test copy to a fresh loan.
        testLoanConfig.loan.outstandingPrincipalPaise =
          testLoanConfig.loan.principalPaise;

        const freshTestLoanConfig = JSON.stringify(testLoanConfig);

        const serviceTestId = `payment_service_test_${Date.now()}`;
        const serviceTestName = `SERVICE TEST ${serviceTestId}`;
        let serviceTestTransactionId: string | undefined;
        let serviceTestSecondTransactionId: string | undefined;
        let serviceTestThirdTransactionId: string | undefined;

        try {
          // Create an isolated copy of the test loan.
          await db.runAsync(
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
          const paymentResult = await recordCommitmentPayment(db, {
            commitmentId: serviceTestId,
            accountId: testAccount.id,
            categoryId: billsCategory.id,
            paymentAmountPaise: 200000,
            paidAt: new Date().toISOString(),
            notes: 'Temporary payment-service integration test',
          });

          serviceTestTransactionId = paymentResult.transactionId;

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
          const secondPaymentResult = await recordCommitmentPayment(db, {
            commitmentId: serviceTestId,
            accountId: testAccount.id,
            categoryId: billsCategory.id,
            paymentAmountPaise: 180439,
            paidAt: new Date().toISOString(),
            notes: 'Temporary second partial-payment integration test',
          });

          serviceTestSecondTransactionId = secondPaymentResult.transactionId;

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

          console.log(
            'MONTHLY DUE-DATE ADVANCEMENT TEST PASSED:',
            updatedDueDate.next_due_date
          );

          // Verify that a manually supplied monthly due date overrides auto-advancement.
          const overridePaymentResult = await recordCommitmentPayment(db, {
            commitmentId: serviceTestId,
            accountId: testAccount.id,
            categoryId: billsCategory.id,
            paymentAmountPaise: 380439,
            paidAt: new Date().toISOString(),
            nextDueDate: '2027-03-20',
            notes: 'Temporary monthly due-date override test',
          });

          serviceTestThirdTransactionId = overridePaymentResult.transactionId;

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

          console.log(
            'MONTHLY DUE-DATE OVERRIDE TEST PASSED:',
            overriddenDueDate.next_due_date
          );

          console.log(
            'SECOND PARTIAL PAYMENT TEST PASSED:',
            secondPaymentResult
          );

          console.log('PAYMENT SERVICE TEST PASSED:', paymentResult);
        } finally {
          // Remove linked payment first, then its transaction.
          await db.runAsync(
            'DELETE FROM commitment_payments WHERE commitment_id = ?',
            serviceTestId
          );

          if (serviceTestTransactionId) {
            await db.runAsync(
              'DELETE FROM transactions WHERE id = ?',
              serviceTestTransactionId
            );
          }

          if (serviceTestSecondTransactionId) {
            await db.runAsync(
              'DELETE FROM transactions WHERE id = ?',
              serviceTestSecondTransactionId
            );
          }

          if (serviceTestThirdTransactionId) {
            await db.runAsync(
              'DELETE FROM transactions WHERE id = ?',
              serviceTestThirdTransactionId
            );
          }

          await db.runAsync(
            'DELETE FROM financial_commitments WHERE id = ?',
            serviceTestId
          );

          console.log('Payment-service temporary records cleaned up.');
        }

        // Integration test: manually allocate an unapplied EMI payment.
        const manualAllocationTestId = `manual_allocation_test_${Date.now()}`;
        const manualAllocationTestName = `MANUAL ALLOCATION TEST ${manualAllocationTestId}`;
        let manualAllocationTransactionId: string | undefined;
        let followUpTransactionId: string | undefined;

        try {
          // Create an isolated EMI commitment with a fresh outstanding balance.
          const manualAllocationConfig = JSON.parse(
            sourceLoan.configuration_json
          );

          manualAllocationConfig.loan.outstandingPrincipalPaise =
            manualAllocationConfig.loan.principalPaise;

          await db.runAsync(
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
          const originalPayment = await recordCommitmentPayment(db, {
            commitmentId: manualAllocationTestId,
            accountId: testAccount.id,
            categoryId: billsCategory.id,
            paymentAmountPaise: 760878,
            paidAt: new Date().toISOString(),
            notes: 'Manual allocation integration test',
          });

          manualAllocationTransactionId = originalPayment.transactionId;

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

          const firstAllocation = await allocateUnappliedPayment(db, {
            paymentId: originalPayment.paymentId,
            installmentNumber: 2,
            amountPaise: firstAllocationAmount,
          });

          const expectedRemaining =
            originalPayment.unappliedPaise - firstAllocationAmount;

          if (
            firstAllocation.amountPaise !== firstAllocationAmount ||
            firstAllocation.remainingUnappliedPaise !== expectedRemaining
          ) {
            throw new Error('First partial allocation failed.');
          }

          // Allocate the remaining balance to the same instalment.
          const secondAllocation = await allocateUnappliedPayment(db, {
            paymentId: originalPayment.paymentId,
            installmentNumber: 2,
            amountPaise: expectedRemaining,
          });

          if (
            secondAllocation.amountPaise !== expectedRemaining ||
            secondAllocation.remainingUnappliedPaise !== 0
          ) {
            throw new Error('Second partial allocation failed.');
          }

          // Verify that over-allocation is rejected.
          let overAllocationRejected = false;

          try {
            await allocateUnappliedPayment(db, {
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

          console.log('SPLIT EMI ALLOCATION TEST PASSED:', {
            firstAllocationPaise: firstAllocation.amountPaise,
            secondAllocationPaise: secondAllocation.amountPaise,
            remainingUnappliedPaise:
              secondAllocation.remainingUnappliedPaise,
            overAllocationRejected,
          });

          // Verify the next payment skips the manually completed instalment.
          const followUpPayment = await recordCommitmentPayment(db, {
            commitmentId: manualAllocationTestId,
            accountId: testAccount.id,
            categoryId: billsCategory.id,
            paymentAmountPaise: 380439,
            paidAt: new Date().toISOString(),
            notes: 'Next instalment regression test',
          });

          followUpTransactionId = followUpPayment.transactionId;

          if (followUpPayment.installmentNumber !== 3) {
            throw new Error(
              `Expected next payment to select instalment 3, but selected ${followUpPayment.installmentNumber}.`
            );
          }

          console.log('MANUAL ALLOCATION NEXT-INSTALLMENT TEST PASSED:', {
            manuallyCompletedInstallment: 2,
            nextPaymentInstallment: followUpPayment.installmentNumber,
          });
        } finally {
          // Remove temporary records without touching the real test loan.
          await db.runAsync(
            'DELETE FROM commitment_payments WHERE commitment_id = ?',
            manualAllocationTestId
          );

          if (manualAllocationTransactionId) {
            await db.runAsync(
              'DELETE FROM transactions WHERE id = ?',
              manualAllocationTransactionId
            );
          }

          if (followUpTransactionId) {
            await db.runAsync(
              'DELETE FROM transactions WHERE id = ?',
              followUpTransactionId
            );
          }

          await db.runAsync(
            'DELETE FROM financial_commitments WHERE id = ?',
            manualAllocationTestId
          );

          console.log('Manual allocation test records cleaned up.');
        }

        // Integration test: custom commitment requires a manual next due date.
        const customTestId = `custom_payment_test_${Date.now()}`;
        const customTestName = `CUSTOM TEST ${customTestId}`;
        let customTestTransactionIds: string[] = [];

        try {
          await db.runAsync(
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
          const firstCustomPayment = await recordCommitmentPayment(db, {
            commitmentId: customTestId,
            accountId: testAccount.id,
            categoryId: billsCategory.id,
            paymentAmountPaise: 200000,
            paidAt: new Date().toISOString(),
          });

          customTestTransactionIds.push(firstCustomPayment.transactionId);

          let missingDateRejected = false;

          try {
            await recordCommitmentPayment(db, {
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
          const completedCustomPayment = await recordCommitmentPayment(db, {
            commitmentId: customTestId,
            accountId: testAccount.id,
            categoryId: billsCategory.id,
            paymentAmountPaise: 180439,
            paidAt: new Date().toISOString(),
            nextDueDate: '2027-02-20',
          });

          customTestTransactionIds.push(completedCustomPayment.transactionId);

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

          console.log(
            'CUSTOM DUE-DATE MANUAL UPDATE TEST PASSED:',
            customDueDate.next_due_date
          );
        } finally {
          await db.runAsync(
            'DELETE FROM commitment_payments WHERE commitment_id = ?',
            customTestId
          );

          for (const transactionId of customTestTransactionIds) {
            await db.runAsync(
              'DELETE FROM transactions WHERE id = ?',
              transactionId
            );
          }

          await db.runAsync(
            'DELETE FROM financial_commitments WHERE id = ?',
            customTestId
          );

          console.log('Custom payment test records cleaned up.');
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
            `${test.frequency}_payment_test_${Date.now()}`;
          const frequencyTestName = `FREQUENCY TEST ${frequencyTestId}`;

          let frequencyTestTransactionId: string | undefined;

          try {
            await db.runAsync(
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

            const paymentResult = await recordCommitmentPayment(db, {
              commitmentId: frequencyTestId,
              accountId: testAccount.id,
              categoryId: billsCategory.id,
              paymentAmountPaise: 380439,
              paidAt: new Date().toISOString(),
              notes: `Temporary ${test.frequency} advancement test`,
            });

            frequencyTestTransactionId = paymentResult.transactionId;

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

            console.log(
              `${test.frequency.toUpperCase()} DUE-DATE TEST PASSED:`,
              savedDate.next_due_date
            );
          } finally {
            await db.runAsync(
              'DELETE FROM commitment_payments WHERE commitment_id = ?',
              frequencyTestId
            );

            if (frequencyTestTransactionId) {
              await db.runAsync(
                'DELETE FROM transactions WHERE id = ?',
                frequencyTestTransactionId
              );
            }

            await db.runAsync(
              'DELETE FROM financial_commitments WHERE id = ?',
              frequencyTestId
            );
          }
        }

        // One-time correction for the test loan's displayed EMI.
        if (
          loanRecord?.name.toLowerCase() === 'test bike loan' &&
          loanRecord.amount_paise === 435600
        ) {
          const configuration = JSON.parse(
            loanRecord.configuration_json
          );

          if (
            configuration.loan?.principalPaise !== 15000000 ||
            configuration.loan?.annualInterestRate !== 10 ||
            configuration.loan?.tenureMonths !== 48 ||
            configuration.loan?.interestMethod !== 'reducing'
          ) {
            throw new Error(
              'Test loan configuration does not match. EMI was not changed.'
            );
          }

          await db.runAsync(
            `UPDATE financial_commitments
             SET amount_paise = ?,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = ? AND amount_paise = ?`,
            380439,
            loanRecord.id,
            435600
          );

          console.log('Test Bike Loan EMI corrected to ₹3,804.39.');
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

        console.log('REDUCING EMI:', reducingResult);
        console.log('FLAT EMI:', flatResult);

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

        if (active) {
          setResult(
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
              '\n\nTemporary test record verified.'
          );
        }
      } catch (error) {
        if (active) {
          setResult(
            `DATABASE TEST FAILED\n\n${String(error)}`
          );
        }
      } finally {
        // Remove the temporary test account.
        try {
          await db.runAsync(
            'DELETE FROM accounts WHERE id = ?',
            testId
          );
        } catch {
          // Preserve the original test error.
        }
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
