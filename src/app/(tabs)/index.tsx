import { useCallback, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import {
  getAccountBalances,
  getAvailableBalancePaise,
} from '@/core/account-balances';
import { getMonthlyFinanceOverview } from '@/core/financial-analytics';
import { getDashboardHighlights, type DashboardHighlights } from '@/core/financial-analytics';

const COLORS = {
  background: '#F5F2EA',
  card: '#FFFFFF',
  navy: '#172D40',
  green: '#236B4C',
  muted: '#78847F',
  border: '#E8E4DA',
  paleGreen: '#EAF1EB',
  red: '#C65B55',
};

function formatCurrency(amount: number) {
  return (amount < 0 ? '-₹' : '₹') +
    Math.abs(amount).toLocaleString('en-IN');
}

function SectionHeading({
  title,
  action,
}: {
  title: string;
  action?: string;
}) {
  return (
    <View style={styles.sectionHeading}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {action ? <Text style={styles.action}>{action}</Text> : null}
    </View>
  );
}

export default function HomeScreen() {
  const { width } = useWindowDimensions();
  const isWide = width >= 760;
  const database = useSQLiteContext();

  const [balance, setBalance] = useState(0);
  const [income, setIncome] = useState(0);
  const [expenses, setExpenses] = useState(0);
  const [topCategory, setTopCategory] = useState('No spending recorded');
  const [topCategoryShare, setTopCategoryShare] = useState(0);
  const [highlights, setHighlights] = useState<DashboardHighlights>({ budgets: [], commitments: [], savingsGoals: [] });
  const [recentTransactions, setRecentTransactions] = useState<
    {
      id: string;
      title: string;
      category: string;
      date: string;
      amount: number;
      icon: string;
    }[]
  >([]);

  useFocusEffect(
    useCallback(() => {
      let active = true;

      async function loadDashboard() {
        const accountBalances = await getAccountBalances(database);
        const availableBalancePaise =
          getAvailableBalancePaise(accountBalances);

        const now = new Date();
        const formatDate = (date: Date) =>
          `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

        const monthStart = formatDate(
          new Date(now.getFullYear(), now.getMonth(), 1)
        );

        const overview = await getMonthlyFinanceOverview(
          database,
          monthStart,
          formatDate(now)
        );
        const throughDate = formatDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 30));
        const dashboardHighlights = await getDashboardHighlights(database, formatDate(now), throughDate);

        const recentResults = await database.getAllAsync<{
          id: string;
          description: string;
          category_name: string | null;
          type: 'income' | 'expense';
          amount_paise: number;
          occurred_at: string;
        }>(`
          SELECT
            t.id,
            t.description,
            c.name AS category_name,
            t.type,
            t.amount_paise,
            t.occurred_at
          FROM transactions t
          LEFT JOIN categories c ON c.id = t.category_id
          INNER JOIN accounts a ON a.id = t.account_id
          WHERE t.type != 'income' OR a.type != 'credit'
          ORDER BY t.occurred_at DESC, t.created_at DESC
          LIMIT 4;
        `);

        if (active) {
          setBalance(availableBalancePaise / 100);
          setIncome(overview.incomePaise / 100);
          setExpenses(overview.expensesPaise / 100);
          const firstCategory = overview.expenseByCategory[0];
          setTopCategory(firstCategory?.categoryName ?? 'No spending recorded');
          setTopCategoryShare(overview.expensesPaise > 0 && firstCategory
            ? Math.min(firstCategory.amountPaise / overview.expensesPaise, 1)
            : 0);
          setHighlights(dashboardHighlights);
          setRecentTransactions(
            recentResults.map((item) => {
              const transactionDate = new Date(item.occurred_at);
              const today = new Date();
              const yesterday = new Date();
              yesterday.setDate(today.getDate() - 1);

              const isSameDay = (a: Date, b: Date) =>
                a.getFullYear() === b.getFullYear() &&
                a.getMonth() === b.getMonth() &&
                a.getDate() === b.getDate();

              const date = isSameDay(transactionDate, today)
                ? 'Today'
                : isSameDay(transactionDate, yesterday)
                  ? 'Yesterday'
                  : transactionDate.toLocaleDateString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                    });

              return {
                id: item.id,
                title: item.description,
                category: item.category_name ?? item.type,
                date,
                amount:
                  (item.type === 'income' ? 1 : -1) *
                  (item.amount_paise / 100),
                icon: item.type === 'income' ? '💰' : '🧾',
              };
            })
          );
        }
      }

      loadDashboard().catch(console.error);

      return () => {
        active = false;
      };
    }, [database])
  );

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={[
          styles.container,
          isWide && styles.wideContainer,
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View style={styles.header}>
          <View>
            <Text style={styles.brand}>FINASTA</Text>
            <Text style={styles.greeting}>Good morning 👋</Text>
            <Text style={styles.subtitle}>
              Here&apos;s your financial overview.
            </Text>
          </View>

          <View style={styles.avatar}>
            <Text style={styles.avatarText}>V</Text>
          </View>
        </View>

        {/* Balance card */}
        <View style={styles.balanceCard}>
          <Text style={styles.balanceLabel}>TOTAL BALANCE</Text>
          <Text style={styles.balanceAmount}>
            {formatCurrency(balance)}
          </Text>
          <Text style={styles.balanceCaption}>
            Across all your accounts
          </Text>

          <View style={styles.balanceDivider} />

          <View style={styles.balanceFooter}>
            <View>
              <Text style={styles.balanceLabel}>THIS MONTH</Text>
              <Text style={styles.balanceFooterValue}>
                {formatCurrency(income - expenses)}
              </Text>
            </View>
            <View style={styles.balanceBadge}>
              <Text style={styles.balanceBadgeText}>↗ Overview</Text>
            </View>
          </View>
        </View>

        {/* Income and expenses */}
        <View style={styles.summaryRow}>
          <View style={styles.summaryCard}>
            <View style={styles.summaryIcon}>
              <Text>↙</Text>
            </View>
            <Text style={styles.summaryLabel}>Income</Text>
            <Text style={styles.summaryAmount}>
              {formatCurrency(income)}
            </Text>
            <Text style={styles.summaryCaption}>This month</Text>
          </View>

          <View style={styles.summaryCard}>
            <View style={[styles.summaryIcon, styles.expenseIcon]}>
              <Text>↗</Text>
            </View>
            <Text style={styles.summaryLabel}>Expenses</Text>
            <Text style={styles.summaryAmount}>
              {formatCurrency(expenses)}
            </Text>
            <Text style={styles.summaryCaption}>This month</Text>
          </View>
        </View>

        {/* Spending overview */}
        <View style={styles.section}>
          <SectionHeading
            title="Spending overview"
            action="This month"
          />

          <View style={styles.spendingCard}>
            <View style={styles.spendingHeader}>
              <View>
                <Text style={styles.spendingLabel}>Total spent</Text>
                <Text style={styles.spendingAmount}>
                  {formatCurrency(expenses)}
                </Text>
              </View>
              <Text style={styles.spendingPercentage}>Monthly view</Text>
            </View>

            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${topCategoryShare * 100}%` }]} />
            </View>

            <Text style={styles.spendingHint}>
              {topCategoryShare > 0
                ? `${topCategory} is your largest category at ${Math.round(topCategoryShare * 100)}% of recorded spending this month.`
                : 'Add expenses to see your category spending overview.'}
            </Text>
          </View>
        </View>

        <View style={styles.section}>
          <SectionHeading title="Budgets and savings" />
          {highlights.budgets.length === 0 && highlights.savingsGoals.length === 0 ? (
            <View style={styles.transactionCard}><Text style={styles.spendingHint}>Add a budget or savings goal to see progress here.</Text></View>
          ) : (
            <View style={styles.highlightsGrid}>
              {highlights.budgets.slice(0, 3).map((item) => {
                const progress = item.limitPaise > 0 ? Math.max(0, Math.min(item.spentPaise / item.limitPaise, 1)) : item.spentPaise > 0 ? 1 : 0;
                return (
                  <View key={item.id} style={styles.highlightCard}>
                    <Text style={styles.highlightName}>{item.name}</Text>
                    <Text style={styles.transactionCategory}>Budget</Text>
                    <Text style={styles.highlightAmount}>{formatCurrency(item.remainingPaise / 100)} remaining</Text>
                    <View style={styles.highlightTrack}><View style={[styles.highlightFill, { width: `${progress * 100}%` }]} /></View>
                  </View>
                );
              })}
              {highlights.savingsGoals.slice(0, 3).map((item) => {
                const progress = Math.max(0, Math.min(item.savedPaise / item.targetPaise, 1));
                return (
                  <View key={item.id} style={styles.highlightCard}>
                    <Text style={styles.highlightName}>{item.name}</Text>
                    <Text style={styles.transactionCategory}>Savings goal</Text>
                    <Text style={styles.highlightAmount}>{formatCurrency(item.savedPaise / 100)} of {formatCurrency(item.targetPaise / 100)}</Text>
                    <View style={styles.highlightTrack}><View style={[styles.highlightFill, { width: `${progress * 100}%` }]} /></View>
                  </View>
                );
              })}
            </View>
          )}
        </View>

        <View style={styles.section}>
          <SectionHeading title="Upcoming commitments" action="Next 30 days" />
          <View style={styles.transactionCard}>
            {highlights.commitments.length === 0 ? <Text style={styles.spendingHint}>No active commitments are due in the next 30 days.</Text> : highlights.commitments.map((item, index) => (
              <View key={item.id} style={[styles.transaction, index !== highlights.commitments.length - 1 && styles.transactionBorder]}>
                <View style={styles.transactionInfo}>
                  <Text style={styles.transactionTitle}>{item.name}</Text>
                  <Text style={styles.transactionCategory}>{item.type.replace('_', ' ')} · {item.dueDate}</Text>
                </View>
                <Text style={styles.transactionAmount}>{formatCurrency(item.amountPaise / 100)}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* Recent transactions */}
        <View style={styles.section}>
          <SectionHeading
            title="Recent transactions"
            action="See all"
          />

          <View style={styles.transactionCard}>
            {recentTransactions.length === 0 && (
              <Text style={styles.spendingHint}>
                No transactions yet. Add your first transaction to see it here.
              </Text>
            )}
            {recentTransactions.map((item, index) => (
              <View
                key={item.id}
                style={[
                  styles.transaction,
                  index !== recentTransactions.length - 1 &&
                    styles.transactionBorder,
                ]}
              >
                <View style={styles.transactionIcon}>
                  <Text style={styles.transactionEmoji}>{item.icon}</Text>
                </View>

                <View style={styles.transactionInfo}>
                  <Text style={styles.transactionTitle}>{item.title}</Text>
                  <Text style={styles.transactionCategory}>
                    {item.category} · {item.date}
                  </Text>
                </View>

                <Text
                  style={[
                    styles.transactionAmount,
                    item.amount > 0 && styles.incomeText,
                  ]}
                >
                  {formatCurrency(item.amount)}
                </Text>
              </View>
            ))}
          </View>
        </View>

        <Text style={styles.footer}>
          FINASTA · YOUR MONEY, YOUR CLARITY.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  container: {
    padding: 20,
    paddingBottom: 48,
    gap: 24,
  },
  wideContainer: {
    width: '100%',
    maxWidth: 1100,
    alignSelf: 'center',
    padding: 32,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brand: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 3,
    color: COLORS.green,
    marginBottom: 12,
  },
  greeting: {
    fontSize: 25,
    fontWeight: '700',
    color: COLORS.navy,
  },
  subtitle: {
    fontSize: 14,
    color: COLORS.muted,
    marginTop: 5,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.paleGreen,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: COLORS.green,
    fontWeight: '700',
    fontSize: 17,
  },
  balanceCard: {
    backgroundColor: COLORS.navy,
    padding: 24,
    borderRadius: 22,
  },
  balanceLabel: {
    color: '#B7C7C1',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.5,
  },
  balanceAmount: {
    color: '#FFFFFF',
    fontSize: 34,
    fontWeight: '700',
    marginTop: 12,
  },
  balanceCaption: {
    color: '#B7C7C1',
    fontSize: 12,
    marginTop: 5,
  },
  balanceDivider: {
    height: 1,
    backgroundColor: '#40515A',
    marginVertical: 22,
  },
  balanceFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  balanceFooterValue: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '600',
    marginTop: 7,
  },
  balanceBadge: {
    backgroundColor: '#304C42',
    borderRadius: 20,
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  balanceBadgeText: {
    color: '#D9E9DF',
    fontSize: 12,
    fontWeight: '600',
  },
  summaryRow: {
    flexDirection: 'row',
    gap: 14,
  },
  summaryCard: {
    flex: 1,
    backgroundColor: COLORS.card,
    padding: 17,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  summaryIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: COLORS.paleGreen,
    alignItems: 'center',
    justifyContent: 'center',
  },
  expenseIcon: {
    backgroundColor: '#F8EAE7',
  },
  summaryLabel: {
    color: COLORS.muted,
    fontSize: 13,
    marginTop: 14,
  },
  summaryAmount: {
    color: COLORS.navy,
    fontSize: 19,
    fontWeight: '700',
    marginTop: 5,
  },
  summaryCaption: {
    color: COLORS.muted,
    fontSize: 11,
    marginTop: 4,
  },
  section: {
    gap: 14,
  },
  sectionHeading: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sectionTitle: {
    color: COLORS.navy,
    fontSize: 18,
    fontWeight: '700',
  },
  action: {
    color: COLORS.green,
    fontSize: 13,
    fontWeight: '600',
  },
  spendingCard: {
    backgroundColor: COLORS.card,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 20,
  },
  spendingHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  spendingLabel: {
    color: COLORS.muted,
    fontSize: 12,
  },
  spendingAmount: {
    color: COLORS.navy,
    fontSize: 25,
    fontWeight: '700',
    marginTop: 5,
  },
  spendingPercentage: {
    color: COLORS.muted,
    fontSize: 11,
  },
  progressTrack: {
    height: 8,
    backgroundColor: '#EAEFE9',
    borderRadius: 8,
    marginTop: 19,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: COLORS.green,
    borderRadius: 8,
  },
  highlightsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  highlightCard: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 15,
    gap: 7,
    flexGrow: 1,
    flexBasis: 220,
  },
  highlightName: { color: COLORS.navy, fontSize: 14, fontWeight: '700' },
  highlightAmount: { color: COLORS.navy, fontSize: 13, fontWeight: '600' },
  highlightTrack: { height: 7, backgroundColor: '#EAEFE9', borderRadius: 8, overflow: 'hidden', marginTop: 3 },
  highlightFill: { height: '100%', backgroundColor: COLORS.green, borderRadius: 8 },
  spendingHint: {
    color: COLORS.muted,
    fontSize: 12,
    marginTop: 13,
    lineHeight: 19,
  },
  transactionCard: {
    backgroundColor: COLORS.card,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 16,
  },
  transaction: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 17,
    gap: 12,
  },
  transactionBorder: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  transactionIcon: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: COLORS.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  transactionEmoji: {
    fontSize: 19,
  },
  transactionInfo: {
    flex: 1,
  },
  transactionTitle: {
    color: COLORS.navy,
    fontSize: 14,
    fontWeight: '600',
  },
  transactionCategory: {
    color: COLORS.muted,
    fontSize: 11,
    marginTop: 5,
  },
  transactionAmount: {
    color: COLORS.red,
    fontSize: 13,
    fontWeight: '700',
  },
  incomeText: {
    color: COLORS.green,
  },
  footer: {
    color: COLORS.muted,
    fontSize: 10,
    textAlign: 'center',
    letterSpacing: 1.5,
    marginTop: 8,
  },
});
