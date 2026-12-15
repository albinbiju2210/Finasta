import { useFocusEffect, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { parseRupeesToPaise } from '@/core/money';
import {
  createIncomeTarget,
  getIncomeReport,
  getIncomeTargetProgress,
  type IncomeReport,
  type IncomeTargetProgress,
} from '@/core/income-reporting';
import {
  createIncomePlan,
  listIncomePlans,
  setIncomePlanActive,
  updateIncomePlan,
  type IncomeFrequency,
  type IncomePlan,
  type IncomeType,
} from '@/core/income-plans';
import { useTheme } from '@/hooks/use-theme';

const INCOME_TYPES: IncomeType[] = [
  'salary', 'allowance', 'delivery', 'freelance', 'business', 'investment', 'other',
];
const FREQUENCIES: IncomeFrequency[] = ['daily', 'weekly', 'monthly', 'yearly', 'irregular'];
const TARGET_PERIODS = ['daily', 'weekly', 'monthly', 'yearly', 'custom'] as const;

function todayDate(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function formatMoney(paise: number): string {
  return `₹${(paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function IncomePlansScreen() {
  const database = useSQLiteContext();
  const router = useRouter();
  const theme = useTheme();
  const [plans, setPlans] = useState<IncomePlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [incomeType, setIncomeType] = useState<IncomeType>('salary');
  const [frequency, setFrequency] = useState<IncomeFrequency>('monthly');
  const [startDate, setStartDate] = useState(todayDate());
  const [endDate, setEndDate] = useState('');
  const [saving, setSaving] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [report, setReport] = useState<IncomeReport | null>(null);
  const [targets, setTargets] = useState<IncomeTargetProgress[]>([]);
  const [targetName, setTargetName] = useState('');
  const [targetAmount, setTargetAmount] = useState('');
  const [targetPeriod, setTargetPeriod] = useState<typeof TARGET_PERIODS[number]>('monthly');
  const [targetStartDate, setTargetStartDate] = useState(todayDate());
  const [targetEndDate, setTargetEndDate] = useState('');
  const [savingTarget, setSavingTarget] = useState(false);

  const loadPlans = useCallback(async () => {
    try {
      setPlans(await listIncomePlans(database));
    } catch (error) {
      console.error('Failed to load income plans:', error);
      Alert.alert('Error', 'Could not load income plans.');
    } finally {
      setLoading(false);
    }
  }, [database]);

  const loadReporting = useCallback(async () => {
    const now = new Date();
    const toDate = todayDate();
    const rangeStart = new Date(Date.UTC(now.getFullYear(), now.getMonth() - 11, 1));
    const fromDate = `${rangeStart.getUTCFullYear()}-${String(rangeStart.getUTCMonth() + 1).padStart(2, '0')}-01`;
    try {
      const [reportResult, targetResult] = await Promise.all([
        getIncomeReport(database, fromDate, toDate),
        getIncomeTargetProgress(database, toDate),
      ]);
      setReport(reportResult);
      setTargets(targetResult);
    } catch (error) {
      console.error('Failed to load income reporting:', error);
      Alert.alert('Income report unavailable', error instanceof Error ? error.message : 'Could not load income reporting.');
    }
  }, [database]);

  useFocusEffect(
    useCallback(() => {
      void loadPlans();
      void loadReporting();
    }, [loadPlans, loadReporting])
  );

  const savePlan = async () => {
    const amountPaise = parseRupeesToPaise(amount);
    if (amountPaise === null) {
      Alert.alert('Invalid expected amount', 'Enter an amount in rupees.');
      return;
    }
    setSaving(true);
    try {
      const input = {
        name,
        incomeType,
        expectedAmountPaise: amountPaise,
        frequency,
        startDate,
        endDate: endDate.trim() || null,
      };
      if (editingPlanId) {
        await updateIncomePlan(database, editingPlanId, input);
      } else {
        await createIncomePlan(database, input);
      }
      resetForm();
      await loadPlans();
      await loadReporting();
    } catch (error) {
      Alert.alert('Could not save plan', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const resetForm = () => {
    setEditingPlanId(null);
    setName('');
    setAmount('');
    setIncomeType('salary');
    setFrequency('monthly');
    setStartDate(todayDate());
    setEndDate('');
  };

  const startEditingPlan = (plan: IncomePlan) => {
    setEditingPlanId(plan.id);
    setName(plan.name);
    setAmount((plan.expected_amount_paise / 100).toFixed(2));
    setIncomeType(plan.income_type);
    setFrequency(plan.frequency);
    setStartDate(plan.start_date);
    setEndDate(plan.end_date ?? '');
  };

  const togglePlan = async (plan: IncomePlan) => {
    try {
      await setIncomePlanActive(database, plan.id, plan.is_active !== 1);
      await loadPlans();
    } catch (error) {
      Alert.alert('Could not update plan', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  const saveTarget = async () => {
    const amountPaise = parseRupeesToPaise(targetAmount);
    if (amountPaise === null) {
      Alert.alert('Invalid target', 'Enter a positive target amount in rupees.');
      return;
    }
    setSavingTarget(true);
    try {
      await createIncomeTarget(database, {
        name: targetName,
        targetAmountPaise: amountPaise,
        periodType: targetPeriod,
        startDate: targetStartDate,
        endDate: targetPeriod === 'custom' ? targetEndDate : null,
      });
      setTargetName('');
      setTargetAmount('');
      setTargetPeriod('monthly');
      setTargetStartDate(todayDate());
      setTargetEndDate('');
      await loadReporting();
    } catch (error) {
      Alert.alert('Could not save target', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setSavingTarget(false);
    }
  };

  const styles = createStyles(theme);

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable accessibilityRole="button" onPress={() => router.back()}>
          <Text style={styles.back}>← Explore</Text>
        </Pressable>
        <Text style={styles.eyebrow}>FINASTA</Text>
        <Text style={styles.title}>Income plans</Text>
        <Text style={styles.subtitle}>
          Record expected earnings by source and frequency. Plans are forecasts only; they do not create transactions or affect account balances.
        </Text>

        <View style={styles.formCard}>
          <Text style={styles.sectionTitle}>Received income · last 12 months</Text>
          <Text style={styles.subtitle}>Recorded income transactions compared with active plans. Credit account receipts are excluded; archived account history remains included.</Text>
          {report ? (
            <>
              <View style={styles.reportTotals}>
                <View style={styles.reportTotal}>
                  <Text style={styles.label}>RECEIVED</Text>
                  <Text style={styles.amount}>{formatMoney(report.actualPaise)}</Text>
                </View>
                <View style={styles.reportTotal}>
                  <Text style={styles.label}>PLANNED</Text>
                  <Text style={styles.amount}>{formatMoney(report.expectedPaise)}</Text>
                </View>
              </View>
              <Text style={styles.label}>Monthly history</Text>
              {report.months.map((item) => (
                <View key={item.month} style={styles.historyRow}>
                  <Text style={styles.planName}>{item.month}</Text>
                  <Text style={styles.planMeta}>Received {formatMoney(item.actualPaise)} · Planned {formatMoney(item.expectedPaise)}</Text>
                </View>
              ))}
              <Text style={styles.label}>Received by category</Text>
              {report.byCategory.length === 0 ? <Text style={styles.emptyText}>No income transactions in this period.</Text> : report.byCategory.map((item) => (
                <View key={item.categoryId ?? 'uncategorized'} style={styles.historyRow}>
                  <Text style={styles.planName}>{item.categoryName}</Text>
                  <Text style={styles.amount}>{formatMoney(item.amountPaise)}</Text>
                </View>
              ))}
            </>
          ) : <ActivityIndicator color={theme.primary} size="small" />}
        </View>

        <View style={styles.formCard}>
          <Text style={styles.sectionTitle}>Income targets</Text>
          <Text style={styles.subtitle}>Progress uses recorded income transactions within each target period.</Text>
          {targets.length === 0 ? <Text style={styles.emptyText}>No active targets apply today.</Text> : targets.map((target) => {
            const progress = Math.min(target.actualAmountPaise / target.targetAmountPaise, 1);
            return (
              <View key={target.id} style={styles.targetCard}>
                <View style={styles.planHeader}>
                  <View style={styles.planCopy}>
                    <Text style={styles.planName}>{target.name}</Text>
                    <Text style={styles.planMeta}>{target.periodType} · {target.startDate} to {target.endDate}</Text>
                  </View>
                    <Text style={styles.amount}>{Math.floor(Math.min(target.actualAmountPaise / target.targetAmountPaise, 1) * 100)}%</Text>
                </View>
                <View style={styles.targetTrack}><View style={[styles.targetFill, { width: `${progress * 100}%` }]} /></View>
                <Text style={styles.planMeta}>{formatMoney(target.actualAmountPaise)} of {formatMoney(target.targetAmountPaise)}</Text>
              </View>
            );
          })}
          <Text style={styles.label}>Add target</Text>
          <TextInput value={targetName} onChangeText={setTargetName} placeholder="e.g. Monthly earnings" placeholderTextColor={theme.textSecondary} style={styles.input} />
          <TextInput value={targetAmount} onChangeText={setTargetAmount} keyboardType="decimal-pad" placeholder="Target amount in rupees" placeholderTextColor={theme.textSecondary} style={styles.input} />
          <View style={styles.chips}>
            {TARGET_PERIODS.map((item) => (
              <Pressable key={item} onPress={() => setTargetPeriod(item)} style={[styles.chip, targetPeriod === item && styles.chipSelected]}>
                <Text style={[styles.chipText, targetPeriod === item && styles.chipTextSelected]}>{item}</Text>
              </Pressable>
            ))}
          </View>
          <TextInput value={targetStartDate} onChangeText={setTargetStartDate} placeholder="Start date YYYY-MM-DD" placeholderTextColor={theme.textSecondary} style={styles.input} maxLength={10} />
          {targetPeriod === 'custom' && <TextInput value={targetEndDate} onChangeText={setTargetEndDate} placeholder="End date YYYY-MM-DD" placeholderTextColor={theme.textSecondary} style={styles.input} maxLength={10} />}
          <Pressable accessibilityRole="button" disabled={savingTarget} style={[styles.primaryButton, savingTarget && styles.disabled]} onPress={() => void saveTarget()}>
            <Text style={styles.primaryButtonText}>{savingTarget ? 'Saving…' : 'Save income target'}</Text>
          </Pressable>
        </View>

        <View style={styles.formCard}>
          <Text style={styles.sectionTitle}>{editingPlanId ? 'Edit expected income' : 'Add expected income'}</Text>
          <Text style={styles.label}>Source name</Text>
          <TextInput value={name} onChangeText={setName} placeholder="e.g. Monthly salary" placeholderTextColor={theme.textSecondary} style={styles.input} />
          <Text style={styles.label}>Source type</Text>
          <View style={styles.chips}>
            {INCOME_TYPES.map((item) => (
              <Pressable key={item} onPress={() => setIncomeType(item)} style={[styles.chip, incomeType === item && styles.chipSelected]}>
                <Text style={[styles.chipText, incomeType === item && styles.chipTextSelected]}>{item}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.label}>Expected amount per occurrence (₹)</Text>
          <TextInput value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0.00" placeholderTextColor={theme.textSecondary} style={styles.input} />
          <Text style={styles.label}>Frequency</Text>
          <View style={styles.chips}>
            {FREQUENCIES.map((item) => (
              <Pressable key={item} onPress={() => setFrequency(item)} style={[styles.chip, frequency === item && styles.chipSelected]}>
                <Text style={[styles.chipText, frequency === item && styles.chipTextSelected]}>{item}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.label}>Start date (YYYY-MM-DD)</Text>
          <TextInput value={startDate} onChangeText={setStartDate} placeholder="2026-01-01" placeholderTextColor={theme.textSecondary} style={styles.input} maxLength={10} />
          <Text style={styles.label}>End date (optional)</Text>
          <TextInput value={endDate} onChangeText={setEndDate} placeholder="YYYY-MM-DD" placeholderTextColor={theme.textSecondary} style={styles.input} maxLength={10} />
          <Pressable accessibilityRole="button" disabled={saving} style={[styles.primaryButton, saving && styles.disabled]} onPress={() => void savePlan()}>
            <Text style={styles.primaryButtonText}>
              {saving ? 'Saving…' : editingPlanId ? 'Save changes' : 'Save income plan'}
            </Text>
          </Pressable>
          {editingPlanId ? (
            <Pressable accessibilityRole="button" disabled={saving} style={styles.cancelEditButton} onPress={resetForm}>
              <Text style={styles.actionText}>Cancel editing</Text>
            </Pressable>
          ) : null}
        </View>

        <Text style={styles.sectionTitle}>Expected income sources</Text>
        {loading ? <ActivityIndicator color={theme.primary} size="large" /> : plans.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>No income plans yet</Text>
            <Text style={styles.emptyText}>Add a source to plan expected earnings.</Text>
          </View>
        ) : plans.map((plan) => (
          <View key={plan.id} style={styles.planCard}>
            <View style={styles.planHeader}>
              <View style={styles.planCopy}>
                <Text style={styles.planName}>{plan.name}</Text>
                <Text style={styles.planMeta}>{plan.income_type} · {plan.frequency} · {plan.is_active ? 'Active' : 'Inactive'}</Text>
              </View>
              <Text style={styles.amount}>{formatMoney(plan.expected_amount_paise)}</Text>
            </View>
            <Text style={styles.dateRange}>{plan.start_date}{plan.end_date ? ` – ${plan.end_date}` : ' · no end date'}</Text>
            <View style={styles.planActions}>
              <Pressable accessibilityRole="button" style={styles.actionButton} onPress={() => startEditingPlan(plan)}>
                <Text style={styles.actionText}>Edit plan</Text>
              </Pressable>
              <Pressable accessibilityRole="button" style={styles.actionButton} onPress={() => void togglePlan(plan)}>
                <Text style={styles.actionText}>{plan.is_active ? 'Deactivate plan' : 'Reactivate plan'}</Text>
              </Pressable>
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

function createStyles(theme: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.background },
    content: { width: '100%', maxWidth: 800, alignSelf: 'center', padding: 22, paddingBottom: 48, gap: 14 },
    back: { color: theme.primary, fontWeight: '700', paddingVertical: 6 },
    eyebrow: { color: theme.primary, fontSize: 11, fontWeight: '800', letterSpacing: 3, marginTop: 8 },
    title: { color: theme.text, fontSize: 30, fontWeight: '700' },
    subtitle: { color: theme.textSecondary, fontSize: 14, lineHeight: 21 },
    formCard: { backgroundColor: theme.card, borderRadius: 18, padding: 18, marginVertical: 8, borderWidth: 1, borderColor: theme.border },
    reportTotals: { flexDirection: 'row', gap: 20, flexWrap: 'wrap' },
    reportTotal: { flexGrow: 1, minWidth: 130, paddingVertical: 10 },
    historyRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: theme.border },
    targetCard: { backgroundColor: theme.background, borderRadius: 12, padding: 13, gap: 9, marginTop: 8 },
    targetTrack: { height: 8, overflow: 'hidden', borderRadius: 5, backgroundColor: theme.border },
    targetFill: { height: '100%', borderRadius: 5, backgroundColor: theme.primary },
    sectionTitle: { color: theme.text, fontSize: 18, fontWeight: '700' },
    label: { color: theme.text, fontSize: 13, fontWeight: '600', marginTop: 14, marginBottom: 7 },
    input: { backgroundColor: theme.background, borderColor: theme.border, borderWidth: 1, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 12, color: theme.text, fontSize: 15 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: { borderWidth: 1, borderColor: theme.border, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8 },
    chipSelected: { backgroundColor: theme.primary, borderColor: theme.primary },
    chipText: { color: theme.textSecondary, textTransform: 'capitalize', fontSize: 12 },
    chipTextSelected: { color: theme.primaryForeground, fontWeight: '700' },
    primaryButton: { backgroundColor: theme.primary, borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 18 },
    primaryButtonText: { color: theme.primaryForeground, fontWeight: '700', fontSize: 14 },
    disabled: { opacity: 0.55 },
    emptyCard: { backgroundColor: theme.card, borderRadius: 16, padding: 22, borderWidth: 1, borderColor: theme.border },
    emptyTitle: { color: theme.text, fontSize: 16, fontWeight: '700' },
    emptyText: { color: theme.textSecondary, marginTop: 6 },
    planCard: { backgroundColor: theme.card, borderRadius: 18, padding: 18, borderWidth: 1, borderColor: theme.border, marginBottom: 12 },
    planHeader: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
    planCopy: { flex: 1 },
    planName: { color: theme.text, fontWeight: '700', fontSize: 16 },
    planMeta: { color: theme.textSecondary, fontSize: 12, textTransform: 'capitalize', marginTop: 5 },
    amount: { color: theme.primary, fontWeight: '700' },
    dateRange: { color: theme.textSecondary, fontSize: 12, marginTop: 10 },
    actionButton: { alignSelf: 'flex-start', borderWidth: 1, borderColor: theme.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, marginTop: 12 },
    planActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    cancelEditButton: { alignSelf: 'center', paddingVertical: 10, marginTop: 8 },
    actionText: { color: theme.primary, fontSize: 12, fontWeight: '700' },
  });
}
