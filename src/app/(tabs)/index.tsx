import { savingsProgress } from '@/components/savings-model';
import { liquid, type as typography } from '@/constants/theme';
import { Lens, LiquidScene } from '@/components/liquid';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  StatusBar,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import {
  getAccountBalances,
  getAvailableBalancePaise,
} from '@/core/account-balances';
import {
  getMonthlyFinanceOverview,
  getDashboardHighlights,
  type DashboardHighlights,
  type MonthlyFinanceOverview,
} from '@/core/financial-analytics';

type Month = MonthlyFinanceOverview & { start: Date };

function money(paise: number) {
  const digits = String(Math.abs(paise)).padStart(3, '0');
  const rupees = Number(digits.slice(0, -2)).toLocaleString('en-IN');
  return `${paise < 0 ? '-' : ''}₹${rupees}.${digits.slice(-2)}`;
}

function SectionHeading({ title, action }: { title: string; action?: string }) {
  return (
    <View style={styles.row}>
      <Text accessibilityRole="header" style={styles.heading}>{title}</Text>
      {action && <Text style={styles.caption}>{action}</Text>}
    </View>
  );
}

function Trend({ months }: { months: Month[] }) {
  const [metric, setMetric] = useState<'incomePaise' | 'expensesPaise'>('expensesPaise');
  const [selected, setSelected] = useState(months.length - 1);
  const [width, setWidth] = useState(0);
  const floor = Math.min(0, ...months.map(month => month[metric]));
  const peak = Math.max(1, ...months.map(month => month[metric])) - floor;
  const step = width / months.length;
  const points = months.map((month, index) => ({
    x: step * (index + 0.5),
    y: 78 - 68 * (month[metric] - floor) / peak,
    label: month.start.toLocaleDateString('en-IN', { month: 'short' }),
  }));

  return (
    <View style={styles.trend}>
      <Lens layer="trend" />
      <View style={styles.row}>
        <Text accessibilityRole="header" style={styles.heading}>Monthly trend</Text>
        <View style={styles.switch}>
          <Lens layer="track" />
          {(['incomePaise', 'expensesPaise'] as const).map(key => (
            <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected: metric === key }}
              onPress={() => setMetric(key)} style={({ pressed }) => [styles.segment, pressed && styles.pressed]}>
              {metric === key && <Lens layer="segment" />}
              <Text style={[styles.control, styles.segmentLabel, metric !== key && styles.inactive]}>
                {key === 'incomePaise' ? 'Income' : 'Expenses'}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
      <View style={styles.row}>
        <Text style={styles.value}>{money(months[selected][metric])}</Text>
        <Text style={styles.caption}>
          {selected === months.length - 1 ? 'Month to date' :
            months[selected].start.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}
        </Text>
      </View>
      <View style={styles.plot} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
        {[10, 44, 78].map(top => <View key={top} style={[styles.grid, { top }]} />)}
        {width > 0 && points.slice(1).map(({ x, y }, i) => {
          const previous = points[i];
          const dy = y - previous.y;
          const length = Math.hypot(step, dy);
          return <View key={i} style={[styles.line, {
            width: length + 1,
            left: (previous.x + x - length) / 2,
            top: (previous.y + y) / 2 - 1,
            transform: [{ rotate: `${Math.atan2(dy, step)}rad` }],
          }]} />;
        })}
        {points.map(({ label, y }, index) => (
          <Pressable key={label} accessibilityRole="button" accessibilityState={{ selected: selected === index }}
            accessibilityLabel={`${label}, ${money(months[index][metric])}`}
            onPress={() => setSelected(index)} style={styles.month}>
            <View style={[styles.dot, { top: y - 5 }, selected === index && styles.dark]} />
            <Text style={[styles.caption, selected === index && styles.bold]}>{label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

export default function HomeScreen() {
  useFocusEffect(useCallback(() => {
    if (Platform.OS === 'web') return;
    const entry = StatusBar.pushStackEntry({ barStyle: 'dark-content' });
    return () => { StatusBar.popStackEntry(entry); };
  }, []));
  const [attempt, setAttempt] = useState(0);
  return <Dashboard key={attempt} onRetry={() => setAttempt(n => n + 1)} />;
}

function Dashboard({ onRetry }: { onRetry: () => void }) {
  const { width, fontScale } = useWindowDimensions();
  const database = useSQLiteContext();

  const [balance, setBalance] = useState(0);
  const [months, setMonths] = useState<Month[]>([]);
  const [historyFailed, setHistoryFailed] = useState(false);
  const [failed, setFailed] = useState(false);
  const [highlights, setHighlights] = useState<DashboardHighlights>({ budgets: [], commitments: [], savingsGoals: [] });
  const [recentTransactions, setRecentTransactions] = useState<
    {
      id: string;
      title: string;
      category: string;
      date: string;
      amount: number;
    }[]
  >([]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setFailed(false);
      setHistoryFailed(false);

      async function loadDashboard() {
        const accountBalances = await getAccountBalances(database);
        const availableBalancePaise =
          getAvailableBalancePaise(accountBalances);

        const now = new Date();
        const formatDate = (date: Date) =>
          `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

        const overview = await getMonthlyFinanceOverview(
          database, formatDate(new Date(now.getFullYear(), now.getMonth(), 1)), formatDate(now)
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
          setBalance(availableBalancePaise);
          const current = { start: new Date(now.getFullYear(), now.getMonth(), 1), ...overview };
          setMonths([current]);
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
                amount: item.type === 'income' ? item.amount_paise : -item.amount_paise,
              };
            })
          );

          // Earlier periods are optional. Keep today's dashboard usable if history fails.
          try {
            const history = await Promise.all(Array.from({ length: 5 }, async (_, i) => {
              const start = new Date(now.getFullYear(), now.getMonth() + i - 5, 1);
              const end = new Date(start.getFullYear(), start.getMonth() + 1, 0);
              return { start, ...await getMonthlyFinanceOverview(database, formatDate(start), formatDate(end)) };
            }));
            if (active) setMonths([...history, current]);
          } catch (error) {
            console.error(error);
            if (active) setHistoryFailed(true);
          }
        }
      }

      loadDashboard().catch(error => {
        console.error(error);
        if (active) setFailed(true);
      });

      return () => { active = false; };
    }, [database])
  );

  const current = months[months.length - 1];
  if (failed || !current) {
    return (
      <SafeAreaView style={[styles.safeArea, styles.center]}>
        {failed ? <>
          <Text style={styles.heading}>Couldn’t load your dashboard</Text>
          <Pressable accessibilityRole="button" style={[styles.pill, styles.dark]} onPress={onRetry}>
            <Text style={styles.onDark}>Try again</Text>
          </Pressable>
        </> : <ActivityIndicator color={liquid.type} />}
      </SafeAreaView>
    );
  }

  const compact = width < 360 || fontScale > 1.2 ||
    (width < 450 && Math.max(money(current.incomePaise).length, money(current.expensesPaise).length) > 11);
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const category = current.expenseByCategory[0];
  const share = category && !current.expenseByCategory.some(r => r.amountPaise < 0) && current.expensesPaise > 0 ? category.amountPaise / current.expensesPaise : 0;

  return (
    <SafeAreaView style={styles.safeArea}>
      <LiquidScene>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
        <View style={styles.row}>
          <View style={{ gap: 4 }}>
            <Text style={styles.brand}>FINASTA</Text>
            <Text accessibilityRole="header" style={styles.greeting}>{greeting}</Text>
          </View>
          <Pressable accessibilityRole="button" onPress={() => router.push('/analytics')} style={({ pressed }) => [styles.pill, pressed && styles.pressed]}>
            <Lens />
            <Text style={styles.control}>Analytics  ↗</Text>
          </Pressable>
        </View>
        <View style={styles.balancePanel}>
          <Lens layer="balance" />
          <View style={styles.row}>
            <Text style={styles.heroLabel}>Available balance</Text>
            <Pressable accessibilityRole="button" onPress={() => router.navigate('/accounts')} style={({ pressed }) => [styles.pill, pressed && styles.pressed]}>
              <Lens layer="segment" />
              <Text style={[styles.control, styles.strong]}>Accounts  ↗</Text>
            </Pressable>
          </View>
          <Text numberOfLines={1} adjustsFontSizeToFit style={styles.balance}>{money(balance)}</Text>
          <Text style={styles.heroLabel}>Cash, bank and wallet accounts</Text>
          <View style={[styles.row, styles.divider]}>
            <Text style={styles.heroLabel}>Net this month</Text>
            <Text style={[styles.value, styles.strong]}>{money(current.netPaise)}</Text>
          </View>
        </View>
        <SectionHeading title="This month" action={current.start.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })} />
        <View style={[styles.summary, compact && styles.stack]}>
          {(['Income', 'Expenses'] as const).map(label => (
            <View key={label} style={[styles.metric, !compact && styles.flex]}>
              <Lens layer="metric" />
              <View style={styles.inline}>
                <Text style={[styles.arrow, label === 'Income' ? styles.inflow : styles.outflow]}>{label === 'Income' ? '↙' : '↗'}</Text>
                <Text style={styles.caption}>{label}</Text>
              </View>
              <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.value, { color: label === 'Income' ? liquid.success : liquid.danger }]}>
                {money(label === 'Income' ? current.incomePaise : current.expensesPaise)}
              </Text>
            </View>
          ))}
        </View>
        {highlights.personal && <Pressable accessibilityRole="button" onPress={() => router.push('/debts')} style={styles.card}>
          <Lens layer="trend" />
          <Text style={styles.heading}>Debts & Receivables ↗</Text>
          <Text style={styles.caption}>I owe {money(highlights.personal.owe)} · Owed to me {money(highlights.personal.lent)}</Text>
        </Pressable>}
        {months.length === 6 ? <Trend months={months} /> :
          historyFailed ? <Text style={styles.caption}>Monthly trend unavailable.</Text> : <ActivityIndicator color={liquid.type} />}
        <View style={styles.card}>
          <Lens layer="trend" />
          <SectionHeading title="Top spending category" action="This month" />
          {share > 0 ? <>
            <View style={styles.row}>
              <Text style={styles.bold}>{category.categoryName}</Text>
              <Text style={styles.caption}>{money(category.amountPaise)} · {Math.round(share * 100)}%</Text>
            </View>
            <View style={styles.highlightTrack}>
              <View style={[styles.highlightFill, { width: `${share * 100}%` }]} />
            </View>
          </> : <Text style={styles.caption}>{current.expenseByCategory.some(r => r.amountPaise < 0) ? 'Interest corrections included in net expenses.' : 'No expenses recorded this month.'}</Text>}
        </View>

        <View style={styles.section}>
          <SectionHeading title="Budgets and savings" />
          {highlights.budgets.length === 0 && highlights.savingsGoals.length === 0 ? (
            <View style={styles.card}>
              <Lens layer="trend" />
              <Text style={styles.caption}>Add a budget or savings goal to see progress here.</Text>
            </View>
          ) : (
            <View style={styles.highlightsGrid}>
              {highlights.budgets.slice(0, 3).map((item) => {
                const progress = item.limitPaise > 0 ? Math.max(0, Math.min(item.spentPaise / item.limitPaise, 1)) : item.spentPaise > 0 ? 1 : 0;
                return (
                  <View key={item.id} style={[styles.card, styles.highlightCard]}>
                    <Lens layer="trend" />
                    <Text style={styles.bold}>{item.name}</Text>
                    <Text style={styles.caption}>Budget</Text>
                    <Text style={styles.highlightAmount}>{money(item.remainingPaise)} remaining</Text>
                    <View style={styles.highlightTrack}><View style={[styles.highlightFill, { width: `${progress * 100}%` }]} /></View>
                  </View>
                );
              })}
              {highlights.savingsGoals.slice(0, 3).map((item) => {
                const { fraction: progress } = savingsProgress(item.savedPaise, item.targetPaise);
                return (
                  <View key={item.id} style={[styles.card, styles.highlightCard]}>
                    <Lens layer="trend" />
                    <Text style={styles.bold}>{item.name}</Text>
                    <Text style={styles.caption}>Savings goal</Text>
                    <Text style={styles.highlightAmount}>{money(item.savedPaise)} of {money(item.targetPaise)}</Text>
                    <View style={styles.highlightTrack}><View style={[styles.highlightFill, { width: `${progress * 100}%` }]} /></View>
                  </View>
                );
              })}
            </View>
          )}
        </View>

        <View style={styles.section}>
          <SectionHeading title="Upcoming commitments" action="Next 30 days" />
          <View style={styles.card}>
            <Lens layer="trend" />
            {highlights.commitments.length === 0 ? <Text style={styles.caption}>No active commitments are due in the next 30 days.</Text> : highlights.commitments.map((item, index) => (
              <View key={item.id} style={[styles.transaction, compact && styles.stack, index !== highlights.commitments.length - 1 && styles.transactionBorder]}>
                <View style={!compact && styles.flex}>
                  <Text style={styles.bold}>{item.name}</Text>
                  <Text style={styles.caption}>{item.type.replace('_', ' ')} · {item.dueDate}</Text>
                </View>
                <Text style={[styles.transactionAmount, { color: liquid.type }]}>{money(item.amountPaise)}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* Recent transactions */}
        <View style={styles.section}>
          <View style={styles.row}>
            <Text accessibilityRole="header" style={styles.heading}>Recent transactions</Text>
            <Pressable accessibilityRole="button" style={styles.pill} onPress={() => router.navigate('/transactions')}>
              <Text style={styles.control}>See all  ↗</Text>
            </Pressable>
          </View>

          <View style={styles.card}>
            <Lens layer="trend" />
            {recentTransactions.length === 0 && (
              <Text style={styles.caption}>
                No transactions yet. Add your first transaction to see it here.
              </Text>
            )}
            {recentTransactions.map((item, index) => (
              <View
                key={item.id}
                style={[
                  styles.transaction, compact && styles.stack,
                  index !== recentTransactions.length - 1 &&
                    styles.transactionBorder,
                ]}
              >
                <Text style={[styles.arrow, item.amount > 0 ? styles.inflow : styles.outflow]}>{item.amount > 0 ? '↙' : '↗'}</Text>

                <View style={!compact && styles.flex}>
                  <Text style={styles.bold}>{item.title}</Text>
                  <Text style={styles.caption}>
                    {item.category} · {item.date}
                  </Text>
                </View>

                <Text
                  style={[
                    styles.transactionAmount,
                    item.amount > 0 && styles.incomeText,
                  ]}
                >
                  {money(item.amount)}
                </Text>
              </View>
            ))}
          </View>
        </View>
      </ScrollView>
      </LiquidScene>
    </SafeAreaView>
  );
}

const ink = liquid.type;
const chartInk = liquid.type;
const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: liquid.base },
  center: { alignItems: 'center', justifyContent: 'center', gap: 16 },
  // Clip the scrolling content above the dock while the scene continues beneath it.
  scroll: { marginBottom: Platform.OS === 'web' ? liquid.dockHeight + liquid.dockInset + 6 : 0 },
  container: { padding: 16, width: '100%', maxWidth: 800, alignSelf: 'center', gap: 18, paddingBottom: Platform.OS === 'web' ? 18 : 48 },
  row: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center',
    justifyContent: 'space-between', gap: 8,
  },
  brand: { color: liquid.label, fontSize: 11, fontWeight: '700', letterSpacing: 3 },
  greeting: { ...typography.heading, color: ink, fontSize: 24 },
  heading: { color: ink, fontSize: 18, fontWeight: '600', letterSpacing: -0.4 },
  pill: { minHeight: 46, justifyContent: 'center', paddingHorizontal: 13, borderRadius: 99 },
  control: { fontWeight: '600', color: ink, fontSize: 13 },
  dark: { backgroundColor: liquid.type },
  onDark: { color: liquid.base },
  balancePanel: { paddingHorizontal: 22, paddingVertical: 20, gap: 8 },
  segment: { flex: 1, minHeight: 44, justifyContent: 'center', alignItems: 'center', borderRadius: 22 },
  segmentLabel: { textAlign: 'center', lineHeight: 18 },
  inactive: { color: liquid.label, fontWeight: '500' },
  pressed: { transform: [{ scale: 0.97 }] },
  heroLabel: { fontSize: 14, color: liquid.label },
  balance: { ...typography.balance, color: ink, fontSize: 42, fontWeight: '500', letterSpacing: -1.4 },
  divider: { borderTopColor: liquid.keyline, borderTopWidth: 1, marginTop: 14, paddingTop: 15 },
  strong: { color: liquid.type },
  summary: { flexDirection: 'row', gap: 12 },
  flex: { flex: 1 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  card: { padding: 16, gap: 12 },
  metric: { gap: 8, padding: 14 },
  trend: { gap: 12, padding: 14 },
  value: { ...typography.number, fontSize: 20, color: ink, fontWeight: '600', letterSpacing: -0.5 },
  arrow: {
    backgroundColor: liquid.secondary, color: chartInk, fontSize: 19, width: 32,
    lineHeight: 32, textAlign: 'center', borderRadius: 16, overflow: 'hidden',
  },
  inflow: { color: liquid.success, backgroundColor: liquid.successMuted },
  outflow: { color: liquid.danger, backgroundColor: liquid.dangerMuted },
  caption: { color: liquid.label, fontSize: 13, lineHeight: 19 },
  bold: { color: ink, fontSize: 15, fontWeight: '600' },
  switch: {
    flexDirection: 'row', width: 166, maxWidth: '100%', padding: 5,
    borderRadius: liquid.layers.track.radius, backgroundColor: liquid.secondary, overflow: 'hidden',
  },
  plot: { flexDirection: 'row' },
  grid: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: liquid.keyline },
  line: { position: 'absolute', height: 2, backgroundColor: chartInk },
  month: { flex: 1, alignItems: 'center', paddingTop: 92 },
  dot: {
    position: 'absolute', width: 10, height: 10, borderRadius: 5,
    backgroundColor: liquid.base, borderColor: chartInk, borderWidth: 2,
  },
  section: { gap: 10, marginTop: 6 },
  highlightsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  highlightCard: { flexGrow: 1, flexBasis: 220 },
  highlightAmount: { color: ink, fontSize: 16, fontWeight: '600' },
  highlightTrack: { height: 7, backgroundColor: liquid.keyline, borderRadius: 8, overflow: 'hidden' },
  highlightFill: { height: '100%', backgroundColor: chartInk, borderRadius: 8 },
  transaction: { flexDirection: 'row', alignItems: 'center', paddingVertical: 9, gap: 10 },
  stack: { flexDirection: 'column', alignItems: 'stretch' },
  transactionBorder: { borderBottomWidth: 1, borderBottomColor: liquid.keyline },
  transactionAmount: { ...typography.number, color: liquid.danger, fontSize: 15, fontWeight: '600', maxWidth: '60%' },
  incomeText: { color: liquid.success },
});
