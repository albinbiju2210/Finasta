import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { getDashboardHighlights, getLoanAnalyticsSummary, getMonthlyFinanceOverview, type DashboardHighlights, type LoanAnalyticsSummary, type MonthlyFinanceOverview } from '@/core/financial-analytics';
import { useTheme } from '@/hooks/use-theme';

type MonthlyTrend = MonthlyFinanceOverview & { month: string };

function dateOnly(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function formatMoney(paise: number): string {
  const amount = (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${paise < 0 ? '-₹' : '₹'}${amount.replace(/^-/, '')}`;
}

export default function AnalyticsScreen() {
  const database = useSQLiteContext();
  const router = useRouter();
  const theme = useTheme();
  const styles = createStyles(theme);
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<MonthlyFinanceOverview | null>(null);
  const [trend, setTrend] = useState<MonthlyTrend[]>([]);
  const [highlights, setHighlights] = useState<DashboardHighlights>({ budgets: [], commitments: [], savingsGoals: [] });
  const [loans, setLoans] = useState<LoanAnalyticsSummary>({ outstandingPrincipalPaise: 0, interestPaidPaise: 0 });
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const now = new Date();
      const today = dateOnly(now);
      const monthStart = dateOnly(new Date(now.getFullYear(), now.getMonth(), 1));
      const monthWindows: { month: string; start: string; end: string }[] = [];
      for (let offset = 5; offset >= 0; offset -= 1) {
        const start = new Date(now.getFullYear(), now.getMonth() - offset, 1);
        const end = offset === 0 ? now : new Date(start.getFullYear(), start.getMonth() + 1, 0);
        monthWindows.push({ month: start.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' }), start: dateOnly(start), end: dateOnly(end) });
      }
      const dashboard = await getDashboardHighlights(
        database,
        today,
        dateOnly(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 30))
      );
      const [current, monthly, loanSummary] = await Promise.all([
        getMonthlyFinanceOverview(database, monthStart, today),
        Promise.all(monthWindows.map(async (window) => ({
          month: window.month,
          ...await getMonthlyFinanceOverview(database, window.start, window.end),
        }))),
        getLoanAnalyticsSummary(database),
      ]);
      setOverview(current);
      setTrend(monthly);
      setHighlights(dashboard);
      setLoans(loanSummary);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load financial analytics.');
    } finally {
      setLoading(false);
    }
  }, [database]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const maxTrend = Math.max(1, ...trend.flatMap((item) => [item.incomePaise, item.expensesPaise]));

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable accessibilityRole="button" onPress={() => router.back()}><Text style={styles.back}>← Explore</Text></Pressable>
        <Text style={styles.eyebrow}>FINASTA</Text>
        <Text style={styles.title}>Financial analytics</Text>
        <Text style={styles.subtitle}>Local reporting from your recorded transactions, budgets, commitments, and savings history.</Text>
        {loading ? <ActivityIndicator color={theme.primary} size="large" /> : error ? <View style={styles.card}><Text style={styles.error}>{error}</Text><Pressable onPress={() => void load()}><Text style={styles.action}>Try again</Text></Pressable></View> : overview ? (
          <>
            <View style={styles.metrics}>
              <View style={[styles.metricCard, { backgroundColor: theme.primary }]}>
                <Text style={styles.metricLabel}>Income this month</Text><Text style={styles.metricValue}>{formatMoney(overview.incomePaise)}</Text>
              </View>
              <View style={styles.metricCard}>
                <Text style={styles.metricLabel}>Expenses this month</Text><Text style={styles.metricAmount}>{formatMoney(overview.expensesPaise)}</Text>
              </View>
              <View style={styles.metricCard}>
                <Text style={styles.metricLabel}>Income less spending</Text><Text style={styles.metricAmount}>{formatMoney(overview.netPaise)}</Text>
              </View>
            </View>

            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Six-month trend</Text>
              {trend.map((item) => (
                <View key={item.month} style={styles.trendRow}>
                  <Text style={styles.trendMonth}>{item.month}</Text>
                  <View style={styles.trendBars}>
                    <View style={styles.barTrack}><View style={[styles.incomeBar, { width: `${Math.max(2, item.incomePaise / maxTrend * 100)}%` }]} /></View>
                    <View style={styles.barTrack}><View style={[styles.expenseBar, { width: `${Math.max(2, item.expensesPaise / maxTrend * 100)}%` }]} /></View>
                  </View>
                  <View style={styles.trendAmounts}><Text style={styles.trendIncome}>{formatMoney(item.incomePaise)}</Text><Text style={styles.trendExpense}>{formatMoney(item.expensesPaise)}</Text></View>
                </View>
              ))}
              <Text style={styles.legend}>Green: income · Terracotta: expenses</Text>
            </View>

            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Spending by category</Text>
              {overview.expenseByCategory.length === 0 ? <Text style={styles.empty}>No expense entries this month.</Text> : overview.expenseByCategory.slice(0, 8).map((item) => (
                <View key={item.categoryId ?? 'uncategorized'} style={styles.dataRow}><Text style={styles.rowName}>{item.categoryName}</Text><Text style={styles.rowAmount}>{formatMoney(item.amountPaise)}</Text></View>
              ))}
            </View>

            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Budget performance</Text>
              {highlights.budgets.length === 0 ? <Text style={styles.empty}>No active budget periods.</Text> : highlights.budgets.map((item) => (
                <View key={item.id} style={styles.dataRow}><View style={styles.rowCopy}><Text style={styles.rowName}>{item.name}</Text><Text style={styles.rowHint}>{formatMoney(item.spentPaise)} spent · {formatMoney(item.remainingPaise)} remaining</Text></View><Text style={styles.rowAmount}>{item.limitPaise > 0 ? `${Math.round(item.spentPaise * 100 / item.limitPaise)}%` : '—'}</Text></View>
              ))}
            </View>

            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Savings progress</Text>
              {highlights.savingsGoals.length === 0 ? <Text style={styles.empty}>No active or paused savings goals.</Text> : highlights.savingsGoals.map((item) => (
                <View key={item.id} style={styles.dataRow}><View style={styles.rowCopy}><Text style={styles.rowName}>{item.name}</Text><Text style={styles.rowHint}>{formatMoney(item.savedPaise)} of {formatMoney(item.targetPaise)}</Text></View><Text style={styles.rowAmount}>{Math.floor(Math.min(item.savedPaise / item.targetPaise, 1) * 100)}%</Text></View>
              ))}
            </View>

            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Loans and commitments</Text>
              <View style={styles.dataRow}><Text style={styles.rowName}>Outstanding loan principal</Text><Text style={styles.rowAmount}>{formatMoney(loans.outstandingPrincipalPaise)}</Text></View>
              <View style={styles.dataRow}><Text style={styles.rowName}>Interest paid</Text><Text style={styles.rowAmount}>{formatMoney(loans.interestPaidPaise)}</Text></View>
              {highlights.commitments.map((item) => <View key={item.id} style={styles.dataRow}><View style={styles.rowCopy}><Text style={styles.rowName}>{item.name}</Text><Text style={styles.rowHint}>{item.type.replace('_', ' ')} · due {item.dueDate}</Text></View><Text style={styles.rowAmount}>{formatMoney(item.amountPaise)}</Text></View>)}
              {highlights.commitments.length === 0 && <Text style={styles.empty}>No active commitments due in the next 30 days.</Text>}
            </View>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

function createStyles(theme: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.background },
    content: { width: '100%', maxWidth: 900, alignSelf: 'center', padding: 22, paddingBottom: 48, gap: 14 },
    back: { color: theme.primary, fontWeight: '700', paddingVertical: 6 },
    eyebrow: { color: theme.primary, fontSize: 11, fontWeight: '800', letterSpacing: 3, marginTop: 8 },
    title: { color: theme.text, fontSize: 30, fontWeight: '700' },
    subtitle: { color: theme.textSecondary, fontSize: 14, lineHeight: 21 },
    metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    metricCard: { minWidth: 180, flexGrow: 1, backgroundColor: theme.card, borderRadius: 16, borderWidth: 1, borderColor: theme.border, padding: 16, gap: 8 },
    metricLabel: { color: theme.textSecondary, fontSize: 12, fontWeight: '600' },
    metricValue: { color: theme.primaryForeground, fontSize: 21, fontWeight: '800' },
    metricAmount: { color: theme.text, fontSize: 21, fontWeight: '800' },
    card: { backgroundColor: theme.card, borderRadius: 18, borderWidth: 1, borderColor: theme.border, padding: 17, gap: 12 },
    sectionTitle: { color: theme.text, fontSize: 18, fontWeight: '700' },
    trendRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    trendMonth: { color: theme.text, width: 52, fontSize: 12, fontWeight: '600' },
    trendBars: { flex: 1, gap: 4 },
    barTrack: { width: '100%', height: 7, borderRadius: 5, backgroundColor: theme.background, overflow: 'hidden' },
    incomeBar: { height: '100%', backgroundColor: theme.primary, borderRadius: 5 },
    expenseBar: { height: '100%', backgroundColor: '#C65B55', borderRadius: 5 },
    trendAmounts: { width: 105, gap: 3 },
    trendIncome: { color: theme.primary, fontSize: 10, textAlign: 'right' },
    trendExpense: { color: '#C65B55', fontSize: 10, textAlign: 'right' },
    legend: { color: theme.textSecondary, fontSize: 11 },
    dataRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: theme.border },
    rowCopy: { flex: 1, gap: 3 },
    rowName: { color: theme.text, fontSize: 13, fontWeight: '600' },
    rowHint: { color: theme.textSecondary, fontSize: 11 },
    rowAmount: { color: theme.text, fontSize: 13, fontWeight: '700' },
    empty: { color: theme.textSecondary, fontSize: 13 },
    error: { color: '#C65B55', fontSize: 14 },
    action: { color: theme.primary, fontWeight: '700', paddingVertical: 8 },
  });
}
