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
        const balanceResult = await database.getFirstAsync<{
          balance_paise: number;
        }>(`
          SELECT COALESCE(
            SUM(a.opening_balance_paise + COALESCE(t.net_paise, 0)),
            0
          ) AS balance_paise
          FROM accounts a
          LEFT JOIN (
            SELECT
              account_id,
              SUM(
                CASE
                  WHEN type = 'income' THEN amount_paise
                  ELSE -amount_paise
                END
              ) AS net_paise
            FROM transactions
            GROUP BY account_id
          ) t ON t.account_id = a.id
          WHERE a.type IN ('cash', 'bank', 'wallet');
        `);

        const now = new Date();
        const formatDate = (date: Date) =>
          `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

        const monthStart = formatDate(
          new Date(now.getFullYear(), now.getMonth(), 1)
        );

        const nextMonth = formatDate(
          new Date(now.getFullYear(), now.getMonth() + 1, 1)
        );

        const monthlyResult = await database.getFirstAsync<{
          income_paise: number;
          expenses_paise: number;
        }>(
          `
          SELECT
            COALESCE(SUM(
              CASE WHEN type = 'income' THEN amount_paise ELSE 0 END
            ), 0) AS income_paise,
            COALESCE(SUM(
              CASE WHEN type = 'expense' THEN amount_paise ELSE 0 END
            ), 0) AS expenses_paise
          FROM transactions
          WHERE occurred_at >= ? AND occurred_at < ?;
          `,
          `${monthStart}T00:00:00`,
          `${nextMonth}T00:00:00`
        );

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
          ORDER BY t.occurred_at DESC, t.created_at DESC
          LIMIT 4;
        `);

        if (active) {
          setBalance((balanceResult?.balance_paise ?? 0) / 100);
          setIncome((monthlyResult?.income_paise ?? 0) / 100);
          setExpenses((monthlyResult?.expenses_paise ?? 0) / 100);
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
              Here's your financial overview.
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
              <View style={styles.progressFill} />
            </View>

            <Text style={styles.spendingHint}>
              Your spending overview will become more useful as you
              add transactions.
            </Text>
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
    width: '65%',
    height: '100%',
    backgroundColor: COLORS.green,
    borderRadius: 8,
  },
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
