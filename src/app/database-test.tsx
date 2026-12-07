import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';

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
    <View style={styles.container}>
      <Text style={styles.title}>FINASTA Database Test</Text>
      <ActivityIndicator color="#236B4C" />
      <Text style={styles.result}>{result}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F2EA',
    justifyContent: 'center',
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
