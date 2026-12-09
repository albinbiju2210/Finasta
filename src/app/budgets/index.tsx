import { useCallback, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  Pressable,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';

type PeriodType =
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'quarterly'
  | 'yearly'
  | 'custom';

type Budget = {
  id: string;
  name: string;
  period_type: string;
  start_date: string;
  total_limit_paise: number;
};

const COLORS = {
  background: '#F5F2EA',
  navy: '#172D40',
  green: '#236B4C',
  muted: '#78847F',
  white: '#FFFFFF',
  border: '#E8E4DA',
  red: '#C65B55',
};

const periods: PeriodType[] = [
  'daily',
  'weekly',
  'monthly',
  'quarterly',
  'yearly',
  'custom',
];

function makeId() {
  return `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function formatDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getPeriodEnd(start: Date, period: PeriodType) {
  const end = new Date(start);

  switch (period) {
    case 'daily':
      break;
    case 'weekly':
      end.setDate(end.getDate() + 6);
      break;
    case 'monthly':
      end.setMonth(end.getMonth() + 1, 0);
      break;
    case 'quarterly':
      end.setMonth(end.getMonth() + 3, 0);
      break;
    case 'yearly':
      end.setFullYear(end.getFullYear() + 1);
      end.setDate(end.getDate() - 1);
      break;
    case 'custom':
      return null;
  }

  return end;
}

function formatMoney(paise: number) {
  return `₹${(paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function BudgetsScreen() {
  const db = useSQLiteContext();
  const router = useRouter();

  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);

  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [period, setPeriod] = useState<PeriodType>('monthly');
  const [startDate, setStartDate] = useState(formatDate(new Date()));
  const [customEndDate, setCustomEndDate] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  const loadBudgets = useCallback(async () => {
    try {
      const rows = await db.getAllAsync<Budget>(`
        SELECT
          b.id,
          b.name,
          b.period_type,
          b.start_date,
          COALESCE(SUM(a.limit_paise), 0) AS total_limit_paise
        FROM budgets b
        LEFT JOIN budget_allocations a
          ON a.budget_id = b.id
          AND a.parent_allocation_id IS NULL
        WHERE b.is_active = 1
        GROUP BY b.id
        ORDER BY b.created_at DESC
      `);

      setBudgets(rows);
    } catch (error) {
      console.error('Failed to load budgets:', error);
      setMessage('Unable to load budgets.');
    } finally {
      setLoading(false);
    }
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      loadBudgets();
    }, [loadBudgets])
  );

  async function createBudget() {
    setMessage('');

    const trimmedName = name.trim();
    const rupees = Number(amount);
    const amountPaise = Math.round(rupees * 100);

    if (!trimmedName) {
      setMessage('Please enter a budget name.');
      return;
    }

    if (!amount || !Number.isFinite(rupees) || amountPaise <= 0) {
      setMessage('Enter a valid budget amount greater than zero.');
      return;
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
      setMessage('Enter the start date as YYYY-MM-DD.');
      return;
    }

    const start = new Date(`${startDate}T12:00:00`);

    if (
      Number.isNaN(start.getTime()) ||
      formatDate(start) !== startDate
    ) {
      setMessage('Please enter a valid start date.');
      return;
    }

    let periodEnd = getPeriodEnd(start, period);

    if (period === 'custom') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(customEndDate)) {
        setMessage('Enter a valid custom end date.');
        return;
      }

      const customEnd = new Date(`${customEndDate}T12:00:00`);

      if (
        Number.isNaN(customEnd.getTime()) ||
        formatDate(customEnd) !== customEndDate ||
        customEnd < start
      ) {
        setMessage('The end date must be valid and not before the start date.');
        return;
      }

      periodEnd = customEnd;
    }

    if (!periodEnd) {
      setMessage('Unable to calculate the budget period.');
      return;
    }

    const endDate = formatDate(periodEnd);
    const budgetId = makeId();
    const allocationId = makeId();
    const budgetPeriodId = makeId();
    const snapshotId = makeId();

    setSaving(true);

    try {
      await db.withTransactionAsync(async () => {
        await db.runAsync(
          `INSERT INTO budgets (
            id, name, period_type, start_date, end_date,
            is_recurring, rollover_mode, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, 'none', 1)`,
          budgetId,
          trimmedName,
          period,
          startDate,
          endDate,
          period === 'custom' ? 0 : 1
        );

        await db.runAsync(
          `INSERT INTO budget_allocations (
            id, budget_id, parent_allocation_id, category_id,
            name, allocation_type, limit_paise
          ) VALUES (?, ?, NULL, NULL, ?, 'overall', ?)`,
          allocationId,
          budgetId,
          'Overall budget',
          amountPaise
        );

        await db.runAsync(
          `INSERT INTO budget_periods (
            id, budget_id, period_start, period_end, status
          ) VALUES (?, ?, ?, ?, 'active')`,
          budgetPeriodId,
          budgetId,
          startDate,
          endDate
        );

        await db.runAsync(
          `INSERT INTO budget_period_allocations (
            id, budget_period_id, allocation_id,
            allocation_name_snapshot, category_id_snapshot,
            limit_paise, rollover_in_paise
          ) VALUES (?, ?, ?, ?, NULL, ?, 0)`,
          snapshotId,
          budgetPeriodId,
          allocationId,
          'Overall budget',
          amountPaise
        );
      });

      setName('');
      setAmount('');
      setPeriod('monthly');
      setStartDate(formatDate(new Date()));
      setCustomEndDate('');
      setShowForm(false);
      setMessage('Budget created successfully.');

      await loadBudgets();
    } catch (error) {
      console.error('Failed to create budget:', error);
      setMessage('Could not create the budget. Check the console for details.');
    } finally {
      setSaving(false);
    }
  }

  const totalBudget = budgets.reduce(
    (sum, budget) => sum + budget.total_limit_paise,
    0
  );

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.header}>
        <Text style={styles.brand}>FINASTA</Text>
        <Text style={styles.heading}>Budgets</Text>
        <Text style={styles.subtitle}>
          Give every rupee a purpose.
        </Text>
      </View>

      <View style={styles.summaryCard}>
        <Text style={styles.summaryLabel}>Total allocated budget</Text>
        <Text style={styles.summaryAmount}>
          {formatMoney(totalBudget)}
        </Text>
        <Text style={styles.summaryFooter}>
          {budgets.length} active {budgets.length === 1 ? 'budget' : 'budgets'}
        </Text>
      </View>

      <Pressable
        style={styles.primaryButton}
        onPress={() => {
          setMessage('');
          setShowForm(!showForm);
        }}
      >
        <Text style={styles.primaryButtonText}>
          {showForm ? 'Cancel' : '+ Create budget'}
        </Text>
      </Pressable>

      {showForm && (
        <View style={styles.formCard}>
          <Text style={styles.formTitle}>New budget</Text>

          <Text style={styles.label}>Budget name</Text>
          <TextInput
            style={styles.input}
            value={name}
            onChangeText={setName}
            placeholder="e.g. Monthly living expenses"
            placeholderTextColor={COLORS.muted}
          />

          <Text style={styles.label}>Budget amount (₹)</Text>
          <TextInput
            style={styles.input}
            value={amount}
            onChangeText={setAmount}
            placeholder="e.g. 5000"
            placeholderTextColor={COLORS.muted}
            keyboardType="decimal-pad"
          />

          <Text style={styles.label}>Budget period</Text>
          <View style={styles.periodGrid}>
            {periods.map((item) => (
              <Pressable
                key={item}
                onPress={() => setPeriod(item)}
                style={[
                  styles.periodOption,
                  period === item && styles.periodSelected,
                ]}
              >
                <Text
                  style={[
                    styles.periodText,
                    period === item && styles.periodTextSelected,
                  ]}
                >
                  {item.charAt(0).toUpperCase() + item.slice(1)}
                </Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.label}>Start date (YYYY-MM-DD)</Text>
          <TextInput
            style={styles.input}
            value={startDate}
            onChangeText={setStartDate}
            placeholder="2026-12-09"
            autoCapitalize="none"
          />

          {period === 'custom' && (
            <>
              <Text style={styles.label}>End date (YYYY-MM-DD)</Text>
              <TextInput
                style={styles.input}
                value={customEndDate}
                onChangeText={setCustomEndDate}
                placeholder="2026-12-31"
                autoCapitalize="none"
              />
            </>
          )}

          {!!message && (
            <Text style={styles.message}>{message}</Text>
          )}

          <Pressable
            style={[
              styles.primaryButton,
              saving && styles.disabledButton,
            ]}
            disabled={saving}
            onPress={createBudget}
          >
            <Text style={styles.primaryButtonText}>
              {saving ? 'Creating...' : 'Save budget'}
            </Text>
          </Pressable>
        </View>
      )}

      {!showForm && !!message && (
        <Text style={styles.message}>{message}</Text>
      )}

      <Text style={styles.sectionTitle}>Your budgets</Text>

      {loading ? (
        <Text style={styles.emptyText}>Loading budgets...</Text>
      ) : budgets.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyIcon}>◎</Text>
          <Text style={styles.emptyTitle}>No budgets yet</Text>
          <Text style={styles.emptyText}>
            Create your first budget to start planning and tracking your spending.
          </Text>
        </View>
      ) : (
        budgets.map((budget) => (
          <Pressable
            key={budget.id}
            style={styles.budgetCard}
            onPress={() =>
              router.push({
                pathname: '/budgets/[budgetId]',
                params: { budgetId: budget.id },
              })
            }
          >
            <View style={styles.budgetHeader}>
              <Text style={styles.budgetName}>{budget.name}</Text>
              <Text style={styles.periodBadge}>
                {budget.period_type.toUpperCase()}
              </Text>
            </View>
            <Text style={styles.budgetAmount}>
              {formatMoney(budget.total_limit_paise)}
            </Text>
            <Text style={styles.budgetDate}>
              Starts {budget.start_date}
            </Text>
          </Pressable>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.background },
  content: {
    padding: 24,
    paddingBottom: 48,
    width: '100%',
    maxWidth: 900,
    alignSelf: 'center',
    gap: 20,
  },
  header: { gap: 6 },
  brand: {
    color: COLORS.green,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 2,
  },
  heading: {
    color: COLORS.navy,
    fontSize: 30,
    fontWeight: '800',
  },
  subtitle: { color: COLORS.muted, fontSize: 14 },
  summaryCard: {
    backgroundColor: COLORS.navy,
    borderRadius: 20,
    padding: 24,
    gap: 10,
  },
  summaryLabel: { color: '#D5DED9', fontSize: 14 },
  summaryAmount: {
    color: COLORS.white,
    fontSize: 34,
    fontWeight: '800',
  },
  summaryFooter: { color: '#D5DED9', fontSize: 12 },
  primaryButton: {
    backgroundColor: COLORS.green,
    borderRadius: 13,
    padding: 16,
    alignItems: 'center',
  },
  primaryButtonText: {
    color: COLORS.white,
    fontSize: 15,
    fontWeight: '700',
  },
  disabledButton: { opacity: 0.6 },
  formCard: {
    backgroundColor: COLORS.white,
    borderRadius: 18,
    padding: 20,
    gap: 12,
  },
  formTitle: {
    color: COLORS.navy,
    fontSize: 20,
    fontWeight: '800',
    marginBottom: 4,
  },
  label: {
    color: COLORS.navy,
    fontSize: 13,
    fontWeight: '700',
  },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 11,
    padding: 14,
    color: COLORS.navy,
    fontSize: 15,
    backgroundColor: COLORS.background,
  },
  periodGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  periodOption: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 13,
  },
  periodSelected: {
    backgroundColor: COLORS.green,
    borderColor: COLORS.green,
  },
  periodText: {
    color: COLORS.navy,
    fontSize: 13,
    fontWeight: '600',
  },
  periodTextSelected: { color: COLORS.white },
  message: {
    color: COLORS.red,
    fontSize: 13,
    lineHeight: 19,
  },
  sectionTitle: {
    color: COLORS.navy,
    fontSize: 19,
    fontWeight: '700',
  },
  emptyCard: {
    backgroundColor: COLORS.white,
    borderRadius: 18,
    padding: 28,
    alignItems: 'center',
    gap: 12,
  },
  emptyIcon: { color: COLORS.green, fontSize: 38 },
  emptyTitle: {
    color: COLORS.navy,
    fontSize: 18,
    fontWeight: '700',
  },
  emptyText: {
    color: COLORS.muted,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 21,
  },
  budgetCard: {
    backgroundColor: COLORS.white,
    borderRadius: 18,
    padding: 20,
    gap: 10,
  },
  budgetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  budgetName: {
    color: COLORS.navy,
    fontSize: 17,
    fontWeight: '700',
    flex: 1,
  },
  periodBadge: {
    color: COLORS.green,
    fontSize: 11,
    fontWeight: '800',
  },
  budgetAmount: {
    color: COLORS.navy,
    fontSize: 25,
    fontWeight: '800',
  },
  budgetDate: { color: COLORS.muted, fontSize: 12 },
});
