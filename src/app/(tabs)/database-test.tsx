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
          name: string;
          amount_paise: number;
          total_installments: number | null;
          remaining_installments: number | null;
          configuration_json: string;
        }>(
          `SELECT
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
