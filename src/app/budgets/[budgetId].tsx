import { useCallback, useState } from 'react';
import {
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  Pressable,
  View,
  TextInput,
} from 'react-native';
import {
  useFocusEffect,
  useLocalSearchParams,
  useRouter,
} from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';

type Budget = {
  id: string;
  name: string;
  period_type: string;
  start_date: string;
  end_date: string | null;
};

type Allocation = {
  id: string;
  name: string;
  allocation_type: string;
  limit_paise: number;
  category_id: string | null;
  category_name: string | null;
};

type Category = {
  id: string;
  name: string;
};

type CategorySpending = {
  category_id: string;
  spent_paise: number;
};

const COLORS = {
  background: '#F5F2EA',
  navy: '#172D40',
  green: '#236B4C',
  muted: '#78847F',
  white: '#FFFFFF',
  border: '#E5E2D9',
};

function formatMoney(paise: number) {
  return `₹${(paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function BudgetDetailsScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const { budgetId } = useLocalSearchParams<{ budgetId: string }>();

  const [budget, setBudget] = useState<Budget | null>(null);
  const [overallAllocation, setOverallAllocation] =
    useState<Allocation | null>(null);
  const [allocations, setAllocations] = useState<Allocation[]>([]);
  const [categorySpending, setCategorySpending] = useState<
    CategorySpending[]
  >([]);
  const [overallSpent, setOverallSpent] = useState(0);
  const [loading, setLoading] = useState(true);
  const [categories, setCategories] = useState<Category[]>([]);
  const [showAllocationForm, setShowAllocationForm] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<Category | null>(null);
  const [allocationAmount, setAllocationAmount] = useState('');
  const [editingAllocationId, setEditingAllocationId] = useState<string | null>(null);
  const [formError, setFormError] = useState('');
  const [savingAllocation, setSavingAllocation] = useState(false);

  const loadDetails = useCallback(async () => {
    if (!budgetId) return;

    setLoading(true);

    try {
      const budgetRow = await db.getFirstAsync<Budget>(
        `SELECT id, name, period_type, start_date, end_date
         FROM budgets
         WHERE id = ?`,
        budgetId
      );

      const categoryRows = await db.getAllAsync<Category>(
        `SELECT id, name
         FROM categories
         WHERE type = 'expense'
         ORDER BY name ASC`
      );

      setCategories(categoryRows);

      const activePeriod = await db.getFirstAsync<{
        id: string;
        period_start: string;
        period_end: string;
      }>(
        `SELECT id, period_start, period_end
         FROM budget_periods
         WHERE budget_id = ? AND status = 'active'
         ORDER BY period_start DESC
         LIMIT 1`,
        budgetId
      );

      if (activePeriod) {
        const categorySpendingRows =
          await db.getAllAsync<CategorySpending>(
            `SELECT
               category_id,
               COALESCE(SUM(amount_paise), 0) AS spent_paise
             FROM transactions
             WHERE type = 'expense'
               AND category_id IS NOT NULL
               AND substr(occurred_at, 1, 10) >= ?
               AND substr(occurred_at, 1, 10) <= ?
             GROUP BY category_id`,
            activePeriod.period_start,
            activePeriod.period_end
          );

        const overallSpendingRow = await db.getFirstAsync<{
          total_spent: number;
        }>(
          `SELECT COALESCE(SUM(amount_paise), 0) AS total_spent
           FROM transactions
           WHERE type = 'expense'
             AND substr(occurred_at, 1, 10) >= ?
             AND substr(occurred_at, 1, 10) <= ?`,
          activePeriod.period_start,
          activePeriod.period_end
        );

        setCategorySpending(categorySpendingRows);
        setOverallSpent(overallSpendingRow?.total_spent ?? 0);
      } else {
        setCategorySpending([]);
        setOverallSpent(0);
      }

      const overallRow = await db.getFirstAsync<Allocation>(
        `SELECT
           a.id,
           a.name,
           a.allocation_type,
           a.limit_paise,
           a.category_id,
           c.name AS category_name
         FROM budget_allocations a
         LEFT JOIN categories c ON c.id = a.category_id
         WHERE a.budget_id = ?
           AND a.parent_allocation_id IS NULL
           AND a.allocation_type = 'overall'
         LIMIT 1`,
        budgetId
      );

      let childRows: Allocation[] = [];

      if (overallRow) {
        childRows = await db.getAllAsync<Allocation>(
          `SELECT
             a.id,
             a.name,
             a.allocation_type,
             a.limit_paise,
             a.category_id,
             c.name AS category_name
           FROM budget_allocations a
           LEFT JOIN categories c ON c.id = a.category_id
           WHERE a.budget_id = ?
             AND a.parent_allocation_id = ?
           ORDER BY a.priority DESC, a.created_at ASC`,
          budgetId,
          overallRow.id
        );
      }

      setBudget(budgetRow ?? null);
      setOverallAllocation(overallRow ?? null);
      setAllocations(childRows);
    } catch (error) {
      console.error('Failed to load budget details:', error);
    } finally {
      setLoading(false);
    }
  }, [db, budgetId]);

  useFocusEffect(
    useCallback(() => {
      loadDetails();
    }, [loadDetails])
  );

  const overallLimit = overallAllocation?.limit_paise ?? 0;

  const allocatedAmount = allocations.reduce(
    (sum, item) => sum + item.limit_paise,
    0
  );

  const unallocatedAmount = overallLimit - allocatedAmount;

  const overallRemaining = overallLimit - overallSpent;

  const overallProgress =
    overallLimit > 0
      ? Math.min(overallSpent / overallLimit, 1)
      : 0;

  const getCategorySpent = (categoryId: string | null) => {
    if (!categoryId) return 0;

    return (
      categorySpending.find(
        (item) => item.category_id === categoryId
      )?.spent_paise ?? 0
    );
  };

  const startEditingAllocation = (item: Allocation) => {
    const category = categories.find(
      (cat) => cat.id === item.category_id
    );

    if (!category) {
      setFormError('Category not found.');
      return;
    }

    setEditingAllocationId(item.id);
    setSelectedCategory(category);
    setAllocationAmount((item.limit_paise / 100).toString());
    setFormError('');
    setShowAllocationForm(true);
  };

  const saveAllocation = async () => {
    setFormError('');

    if (!overallAllocation || !budgetId) {
      setFormError('Overall budget not found.');
      return;
    }

    if (!selectedCategory) {
      setFormError('Please select a category.');
      return;
    }

    const amount = Number(allocationAmount);

    if (!Number.isFinite(amount) || amount <= 0) {
      setFormError('Enter a valid allocation amount.');
      return;
    }

    const amountPaise = Math.round(amount * 100);

    const currentAllocation = editingAllocationId
      ? allocations.find(item => item.id === editingAllocationId)
      : null;

    const availableAmount =
      unallocatedAmount + (currentAllocation?.limit_paise ?? 0);

    if (amountPaise > availableAmount) {
      setFormError(
        `You can allocate up to ${formatMoney(availableAmount)}.`
      );
      return;
    }

    if (
      allocations.some(
        item =>
          item.category_id === selectedCategory.id &&
          item.id !== editingAllocationId
      )
    ) {
      setFormError('This category is already allocated.');
      return;
    }

    setSavingAllocation(true);

    try {
      const activePeriod = await db.getFirstAsync<{ id: string }>(
        `SELECT id
         FROM budget_periods
         WHERE budget_id = ? AND status = 'active'
         ORDER BY period_start DESC
         LIMIT 1`,
        budgetId
      );

      if (!activePeriod) {
        throw new Error('No active budget period found.');
      }

      if (editingAllocationId) {
        try {
          await db.withTransactionAsync(async () => {
            await db.runAsync(
              `UPDATE budget_allocations
               SET category_id = ?, name = ?, limit_paise = ?
               WHERE id = ? AND budget_id = ?`,
              selectedCategory.id,
              selectedCategory.name,
              amountPaise,
              editingAllocationId,
              budgetId
            );

            await db.runAsync(
              `UPDATE budget_period_allocations
               SET allocation_name_snapshot = ?,
                   category_id_snapshot = ?,
                   limit_paise = ?
               WHERE allocation_id = ?`,
              selectedCategory.name,
              selectedCategory.id,
              amountPaise,
              editingAllocationId
            );
          });

          setEditingAllocationId(null);
          setAllocationAmount('');
          setSelectedCategory(null);
          setShowAllocationForm(false);
          await loadDetails();
          return;
        } catch (error) {
          console.error('Failed to update allocation:', error);
          setFormError('Could not update allocation. Please try again.');
          return;
        }
      }

      const allocationId = `allocation_${Date.now()}`;

      await db.withTransactionAsync(async () => {
        await db.runAsync(
          `INSERT INTO budget_allocations (
            id,
            budget_id,
            parent_allocation_id,
            category_id,
            name,
            allocation_type,
            limit_paise
          ) VALUES (?, ?, ?, ?, ?, 'category', ?)`,
          allocationId,
          budgetId,
          overallAllocation.id,
          selectedCategory.id,
          selectedCategory.name,
          amountPaise
        );

        await db.runAsync(
          `INSERT INTO budget_period_allocations (
            id,
            budget_period_id,
            allocation_id,
            allocation_name_snapshot,
            category_id_snapshot,
            limit_paise
          ) VALUES (?, ?, ?, ?, ?, ?)`,
          `period_allocation_${Date.now()}`,
          activePeriod.id,
          allocationId,
          selectedCategory.name,
          selectedCategory.id,
          amountPaise
        );
      });

      setAllocationAmount('');
      setSelectedCategory(null);
      setShowAllocationForm(false);
      await loadDetails();
    } catch (error) {
      console.error('Failed to save allocation:', error);
      setFormError('Could not save allocation. Please try again.');
    } finally {
      setSavingAllocation(false);
    }
  };

  const performDeleteAllocation = async (item: Allocation) => {
    try {
      await db.withTransactionAsync(async () => {
        const activePeriod = await db.getFirstAsync<{ id: string }>(
          `SELECT id
           FROM budget_periods
           WHERE budget_id = ? AND status = 'active'
           ORDER BY period_start DESC
           LIMIT 1`,
          budgetId
        );

        if (activePeriod) {
          await db.runAsync(
            `DELETE FROM budget_period_allocations
             WHERE allocation_id = ? AND budget_period_id = ?`,
            item.id,
            activePeriod.id
          );
        }

        await db.runAsync(
          `DELETE FROM budget_allocations
           WHERE id = ? AND budget_id = ?`,
          item.id,
          budgetId
        );
      });

      if (editingAllocationId === item.id) {
        setEditingAllocationId(null);
        setShowAllocationForm(false);
      }

      await loadDetails();

      if (Platform.OS === 'web') {
        window.alert('Allocation deleted successfully.');
      } else {
        Alert.alert('Success', 'Allocation deleted successfully.');
      }
    } catch (error) {
      console.error('Failed to delete allocation:', error);

      if (Platform.OS === 'web') {
        window.alert('Could not delete allocation.');
      } else {
        Alert.alert('Error', 'Could not delete allocation.');
      }
    }
  };

  const deleteAllocation = (item: Allocation) => {
    const message = `Are you sure you want to delete ${
      item.category_name ?? item.name
    }?`;

    if (Platform.OS === 'web') {
      if (window.confirm(message)) {
        void performDeleteAllocation(item);
      }
      return;
    }

    Alert.alert('Delete allocation?', message, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void performDeleteAllocation(item);
        },
      },
    ]);
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
    >
      <Pressable onPress={() => router.back()}>
        <Text style={styles.back}>← Back to budgets</Text>
      </Pressable>

      {loading ? (
        <Text style={styles.muted}>Loading budget...</Text>
      ) : !budget ? (
        <Text style={styles.muted}>Budget not found.</Text>
      ) : (
        <>
          <Text style={styles.brand}>FINASTA</Text>
          <Text style={styles.heading}>{budget.name}</Text>
          <Text style={styles.subtitle}>
            {budget.period_type.toUpperCase()} budget
          </Text>

          {/* Overall budget - prominent parent card */}
          <View style={styles.overallCard}>
            <View style={styles.overallTop}>
              <Text style={styles.overallLabel}>OVERALL BUDGET</Text>
              <View style={styles.statusDot} />
            </View>

            <Text style={styles.overallAmount}>
              {formatMoney(overallLimit)}
            </Text>

            <Text style={styles.overallDescription}>
              Your total spending limit
            </Text>

            <View style={styles.spendingSummary}>
              <View>
                <Text style={styles.spendingLabel}>SPENT</Text>
                <Text style={styles.spendingValue}>
                  {formatMoney(overallSpent)}
                </Text>
              </View>

              <View>
                <Text style={styles.spendingLabel}>REMAINING</Text>
                <Text style={styles.spendingValue}>
                  {formatMoney(overallRemaining)}
                </Text>
              </View>
            </View>

            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  { width: `${overallProgress * 100}%` },
                ]}
              />
            </View>

            <View style={styles.overallDivider} />

            <View style={styles.overallFooter}>
              <View>
                <Text style={styles.footerLabel}>START DATE</Text>
                <Text style={styles.footerValue}>{budget.start_date}</Text>
              </View>
              <View>
                <Text style={styles.footerLabel}>PERIOD</Text>
                <Text style={styles.footerValue}>
                  {budget.period_type.toUpperCase()}
                </Text>
              </View>
            </View>
          </View>

          {/* Category allocations */}
          <View style={styles.sectionHeader}>
            <View>
              <Text style={styles.sectionTitle}>Category allocations</Text>
              <Text style={styles.sectionSubtitle}>
                Divide your overall budget into categories
              </Text>
            </View>
            <Text style={styles.countBadge}>{allocations.length}</Text>
          </View>

          <Pressable
            style={styles.addAllocationButton}
            onPress={() => {
              setFormError('');
              setShowAllocationForm(!showAllocationForm);
            }}
          >
            <Text style={styles.addAllocationButtonText}>
              {showAllocationForm ? '✕ Cancel' : '+ Add Allocation'}
            </Text>
          </Pressable>

          {showAllocationForm && (
            <View style={styles.formCard}>
              <Text style={styles.formTitle}>New allocation</Text>

              <Text style={styles.formLabel}>Choose category</Text>

              {categories.length === 0 ? (
                <Text style={styles.muted}>
                  No expense categories found. Add expense categories first.
                </Text>
              ) : (
                <View style={styles.categoryGrid}>
                  {categories.map((category) => {
                    const selected = selectedCategory?.id === category.id;

                    return (
                      <Pressable
                        key={category.id}
                        style={[
                          styles.categoryOption,
                          selected && styles.categoryOptionSelected,
                        ]}
                        onPress={() => {
                          setSelectedCategory(category);
                          setFormError('');
                        }}
                      >
                        <Text
                          style={[
                            styles.categoryOptionText,
                            selected && styles.categoryOptionTextSelected,
                          ]}
                        >
                          {category.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}

              <Text style={styles.formLabel}>Allocation amount (₹)</Text>

              <TextInput
                style={styles.amountInput}
                value={allocationAmount}
                onChangeText={setAllocationAmount}
                placeholder="Enter amount"
                keyboardType="decimal-pad"
              />

              <Text style={styles.availableText}>
                Available: {formatMoney(Math.max(0, unallocatedAmount))}
              </Text>

              {!!formError && (
                <Text style={styles.formError}>{formError}</Text>
              )}

              <Pressable
                style={[
                  styles.saveButton,
                  savingAllocation && styles.saveButtonDisabled,
                ]}
                onPress={saveAllocation}
                disabled={savingAllocation}
              >
                <Text style={styles.saveButtonText}>
                  {savingAllocation ? 'Saving...' : 'Save Allocation'}
                </Text>
              </Pressable>
            </View>
          )}

          {allocations.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyIcon}>＋</Text>
              <Text style={styles.emptyTitle}>No allocations yet</Text>
              <Text style={styles.muted}>
                Your overall budget is ready. Add categories such as Food,
                Fuel and Rent to organise your spending.
              </Text>
            </View>
          ) : (
            <View style={styles.allocationList}>
              {allocations.map((item) => (
                <View key={item.id} style={styles.allocationCard}>
                  <View style={styles.allocationHeader}>
                    <View style={styles.categoryIcon}>
                      <Text style={styles.categoryInitial}>
                        {(item.category_name ?? item.name)
                          .charAt(0)
                          .toUpperCase()}
                      </Text>
                    </View>
                    <View style={styles.allocationInfo}>
                      <Text style={styles.allocationName}>
                        {item.category_name ?? item.name}
                      </Text>
                      <Text style={styles.allocationType}>
                        {item.allocation_type.toUpperCase()}
                      </Text>
                    </View>

                    <Text style={styles.allocationAmount}>
                      {formatMoney(item.limit_paise)}
                    </Text>
                  </View>

                  {(() => {
                    const spent = getCategorySpent(item.category_id);
                    const remaining = item.limit_paise - spent;
                    const progress =
                      item.limit_paise > 0
                        ? Math.min(spent / item.limit_paise, 1)
                        : 0;

                    return (
                      <View style={styles.categorySpending}>
                        <View style={styles.spendingRow}>
                          <Text style={styles.categorySpendingText}>
                            Spent: {formatMoney(spent)}
                          </Text>
                          <Text
                            style={[
                              styles.categorySpendingText,
                              remaining < 0 && styles.negativeAmount,
                            ]}
                          >
                            Remaining: {formatMoney(remaining)}
                          </Text>
                        </View>

                        <View style={styles.categoryProgressTrack}>
                          <View
                            style={[
                              styles.categoryProgressFill,
                              {
                                width: `${progress * 100}%`,
                                backgroundColor:
                                  spent > item.limit_paise
                                    ? '#C34A4A'
                                    : COLORS.green,
                              },
                            ]}
                          />
                        </View>

                        {spent > item.limit_paise && (
                          <Text style={styles.overBudgetWarning}>
                            Over budget by{' '}
                            {formatMoney(spent - item.limit_paise)}
                          </Text>
                        )}
                      </View>
                    );
                  })()}

                  <View style={styles.allocationActions}>
                    <Pressable
                      onPress={() => startEditingAllocation(item)}
                      style={styles.editButton}
                    >
                      <Text style={styles.editButtonText}>Edit</Text>
                    </Pressable>

                    <Pressable
                      onPress={() => deleteAllocation(item)}
                      style={styles.deleteButton}
                    >
                      <Text style={styles.deleteButtonText}>Delete</Text>
                    </Pressable>
                  </View>
                </View>
              ))}
            </View>
          )}

          {/* Allocation summary */}
          <View style={styles.remainingCard}>
            <View style={styles.remainingRow}>
              <Text style={styles.remainingLabel}>Allocated</Text>
              <Text style={styles.remainingValue}>
                {formatMoney(allocatedAmount)}
              </Text>
            </View>

            <View style={styles.remainingRow}>
              <Text style={styles.remainingLabel}>Unallocated</Text>
              <Text
                style={[
                  styles.remainingValue,
                  unallocatedAmount < 0 && styles.negativeAmount,
                ]}
              >
                {formatMoney(unallocatedAmount)}
              </Text>
            </View>
          </View>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  content: {
    padding: 24,
    paddingBottom: 48,
    gap: 18,
    width: '100%',
    maxWidth: 900,
    alignSelf: 'center',
  },
  back: {
    color: COLORS.green,
    fontSize: 15,
    fontWeight: '700',
  },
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
  subtitle: {
    color: COLORS.muted,
    fontSize: 14,
  },
  overallCard: {
    backgroundColor: COLORS.navy,
    borderRadius: 22,
    padding: 26,
    gap: 12,
    minHeight: 225,
  },
  overallTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  overallLabel: {
    color: '#C6D5D0',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  statusDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: '#62B58B',
  },
  overallAmount: {
    color: COLORS.white,
    fontSize: 38,
    fontWeight: '800',
    marginTop: 8,
  },
  overallDescription: {
    color: '#C6D5D0',
    fontSize: 13,
  },
  spendingSummary: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  spendingLabel: {
    color: '#AEBDB9',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
  spendingValue: {
    color: COLORS.white,
    fontSize: 16,
    fontWeight: '800',
    marginTop: 5,
  },
  progressTrack: {
    height: 8,
    backgroundColor: '#405467',
    borderRadius: 10,
    overflow: 'hidden',
    marginTop: 8,
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#62B58B',
    borderRadius: 10,
  },
  overallDivider: {
    height: 1,
    backgroundColor: '#405467',
    marginVertical: 5,
  },
  overallFooter: {
    flexDirection: 'row',
    gap: 48,
  },
  footerLabel: {
    color: '#AEBDB9',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
  footerValue: {
    color: COLORS.white,
    fontSize: 13,
    fontWeight: '600',
    marginTop: 5,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
  },
  sectionTitle: {
    color: COLORS.navy,
    fontSize: 20,
    fontWeight: '800',
  },
  sectionSubtitle: {
    color: COLORS.muted,
    fontSize: 12,
    marginTop: 4,
  },
  countBadge: {
    color: COLORS.green,
    backgroundColor: '#E4EDE5',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    fontSize: 13,
    fontWeight: '800',
    overflow: 'hidden',
  },
  addAllocationButton: {
    backgroundColor: COLORS.green,
    borderRadius: 13,
    padding: 15,
    alignItems: 'center',
  },
  addAllocationButtonText: {
    color: COLORS.white,
    fontSize: 15,
    fontWeight: '800',
  },
  formCard: {
    backgroundColor: COLORS.white,
    borderRadius: 18,
    padding: 20,
    gap: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  formTitle: {
    color: COLORS.navy,
    fontSize: 19,
    fontWeight: '800',
  },
  formLabel: {
    color: COLORS.navy,
    fontSize: 13,
    fontWeight: '700',
  },
  categoryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  categoryOption: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  categoryOptionSelected: {
    backgroundColor: '#E4EDE5',
    borderColor: COLORS.green,
  },
  categoryOptionText: {
    color: COLORS.navy,
    fontSize: 13,
    fontWeight: '600',
  },
  categoryOptionTextSelected: {
    color: COLORS.green,
    fontWeight: '800',
  },
  amountInput: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 11,
    padding: 14,
    color: COLORS.navy,
    fontSize: 17,
  },
  availableText: {
    color: COLORS.green,
    fontSize: 13,
    fontWeight: '700',
  },
  formError: {
    color: '#B33A3A',
    fontSize: 13,
    fontWeight: '600',
  },
  saveButton: {
    backgroundColor: COLORS.navy,
    borderRadius: 12,
    padding: 15,
    alignItems: 'center',
  },
  saveButtonDisabled: {
    opacity: 0.6,
  },
  saveButtonText: {
    color: COLORS.white,
    fontSize: 15,
    fontWeight: '800',
  },
  allocationList: {
    gap: 10,
  },
  allocationCard: {
    backgroundColor: COLORS.white,
    borderRadius: 15,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  allocationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  categoryIcon: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: '#E8EFE9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  categoryInitial: {
    color: COLORS.green,
    fontSize: 17,
    fontWeight: '800',
  },
  allocationInfo: {
    flex: 1,
    gap: 4,
  },
  allocationName: {
    color: COLORS.navy,
    fontSize: 15,
    fontWeight: '700',
  },
  allocationType: {
    color: COLORS.muted,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  allocationAmount: {
    color: COLORS.navy,
    fontSize: 17,
    fontWeight: '800',
  },
  categorySpending: {
    marginTop: 14,
    gap: 8,
  },
  spendingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
  },
  categorySpendingText: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: '600',
  },
  categoryProgressTrack: {
    height: 6,
    backgroundColor: '#E8EDE8',
    borderRadius: 10,
    overflow: 'hidden',
  },
  categoryProgressFill: {
    height: '100%',
    borderRadius: 10,
  },
  overBudgetWarning: {
    color: '#B33A3A',
    fontSize: 12,
    fontWeight: '700',
  },
  allocationActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 12,
  },
  editButton: {
    backgroundColor: '#E8EFE9',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 9,
  },
  editButtonText: {
    color: COLORS.green,
    fontSize: 12,
    fontWeight: '700',
  },
  deleteButton: {
    backgroundColor: '#FCEAEA',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 9,
  },
  deleteButtonText: {
    color: '#B33A3A',
    fontSize: 12,
    fontWeight: '700',
  },
  emptyCard: {
    backgroundColor: COLORS.white,
    borderRadius: 17,
    padding: 24,
    alignItems: 'center',
    gap: 10,
  },
  emptyIcon: {
    color: COLORS.green,
    fontSize: 30,
    fontWeight: '600',
  },
  emptyTitle: {
    color: COLORS.navy,
    fontSize: 17,
    fontWeight: '700',
  },
  muted: {
    color: COLORS.muted,
    fontSize: 14,
    textAlign: 'center',
  },
  remainingCard: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 18,
    gap: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  remainingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  remainingLabel: {
    color: COLORS.muted,
    fontSize: 13,
    fontWeight: '600',
  },
  remainingValue: {
    color: COLORS.navy,
    fontSize: 15,
    fontWeight: '800',
  },
  negativeAmount: {
    color: '#B33A3A',
  },
});
