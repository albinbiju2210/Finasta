import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { parseRupeesToPaise } from '@/core/money';
import {
  createSavingsGoal,
  cancelSavingsGoal,
  listSavingsContributions,
  listSavingsGoals,
  recordSavingsContribution,
  setSavingsGoalPaused,
  type SavingsGoal,
  type SavingsContribution,
} from '@/core/savings-goals';
import { useTheme } from '@/hooks/use-theme';

function todayDate(): string {
  const date = new Date();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function formatMoney(paise: number): string {
  return `₹${(paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function SavingsScreen() {
  const database = useSQLiteContext();
  const theme = useTheme();
  const [goals, setGoals] = useState<SavingsGoal[]>([]);
  const [loading, setLoading] = useState(true);
  const [goalName, setGoalName] = useState('');
  const [targetAmount, setTargetAmount] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [savingGoal, setSavingGoal] = useState(false);
  const [contributionGoal, setContributionGoal] = useState<SavingsGoal | null>(null);
  const [contributionAmount, setContributionAmount] = useState('');
  const [savingContribution, setSavingContribution] = useState(false);
  const [historyGoalId, setHistoryGoalId] = useState<string | null>(null);
  const [cancelGoal, setCancelGoal] = useState<SavingsGoal | null>(null);
  const [cancellingGoal, setCancellingGoal] = useState(false);
  const [contributionHistory, setContributionHistory] = useState<
    Record<string, SavingsContribution[]>
  >({});

  const loadGoals = useCallback(async () => {
    try {
      setGoals(await listSavingsGoals(database));
    } catch (error) {
      console.error('Failed to load savings goals:', error);
      Alert.alert('Error', 'Could not load savings goals.');
    } finally {
      setLoading(false);
    }
  }, [database]);

  useFocusEffect(
    useCallback(() => {
      void loadGoals();
    }, [loadGoals])
  );

  const handleCreateGoal = async () => {
    const amountPaise = parseRupeesToPaise(targetAmount);
    if (amountPaise === null) {
      Alert.alert('Invalid target', 'Enter a valid target amount in rupees.');
      return;
    }
    setSavingGoal(true);
    try {
      await createSavingsGoal(database, {
        name: goalName,
        targetAmountPaise: amountPaise,
        startDate: todayDate(),
        targetDate: targetDate.trim() || null,
      });
      setGoalName('');
      setTargetAmount('');
      setTargetDate('');
      await loadGoals();
    } catch (error) {
      Alert.alert('Could not create goal', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setSavingGoal(false);
    }
  };

  const handleContribution = async () => {
    if (!contributionGoal) return;
    const amountPaise = parseRupeesToPaise(contributionAmount);
    if (amountPaise === null) {
      Alert.alert('Invalid contribution', 'Enter a valid amount in rupees.');
      return;
    }
    setSavingContribution(true);
    try {
      await recordSavingsContribution(database, {
        goalId: contributionGoal.id,
        amountPaise,
        contributedAt: todayDate(),
      });
      setContributionGoal(null);
      setContributionAmount('');
      await loadGoals();
    } catch (error) {
      Alert.alert('Could not record contribution', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setSavingContribution(false);
    }
  };

  const togglePaused = async (goal: SavingsGoal) => {
    try {
      await setSavingsGoalPaused(database, goal.id, goal.status === 'active');
      await loadGoals();
    } catch (error) {
      Alert.alert('Could not update goal', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  const handleCancelGoal = async () => {
    if (!cancelGoal) return;
    setCancellingGoal(true);
    try {
      await cancelSavingsGoal(database, cancelGoal.id);
      setCancelGoal(null);
      await loadGoals();
    } catch (error) {
      Alert.alert('Could not cancel goal', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setCancellingGoal(false);
    }
  };

  const toggleHistory = async (goal: SavingsGoal) => {
    if (historyGoalId === goal.id) {
      setHistoryGoalId(null);
      return;
    }
    try {
      const rows = await listSavingsContributions(database, goal.id);
      setContributionHistory((current) => ({ ...current, [goal.id]: rows }));
      setHistoryGoalId(goal.id);
    } catch (error) {
      Alert.alert('Could not load history', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  const styles = createStyles(theme);

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.eyebrow}>FINASTA</Text>
        <Text style={styles.title}>Savings goals</Text>
        <Text style={styles.subtitle}>
          Track money you are setting aside. Contributions are goal records only; they do not change account balances or expenses.
        </Text>

        <View style={styles.formCard}>
          <Text style={styles.sectionTitle}>Create a goal</Text>
          <Text style={styles.label}>Goal name</Text>
          <TextInput
            value={goalName}
            onChangeText={setGoalName}
            placeholder="e.g. Emergency fund"
            placeholderTextColor={theme.textSecondary}
            style={styles.input}
          />
          <Text style={styles.label}>Target amount (₹)</Text>
          <TextInput
            value={targetAmount}
            onChangeText={setTargetAmount}
            keyboardType="decimal-pad"
            placeholder="0.00"
            placeholderTextColor={theme.textSecondary}
            style={styles.input}
          />
          <Text style={styles.label}>Target date (optional, YYYY-MM-DD)</Text>
          <TextInput
            value={targetDate}
            onChangeText={setTargetDate}
            placeholder="2027-12-31"
            placeholderTextColor={theme.textSecondary}
            style={styles.input}
            maxLength={10}
          />
          <Pressable
            accessibilityRole="button"
            style={[styles.primaryButton, savingGoal && styles.disabledButton]}
            disabled={savingGoal}
            onPress={() => void handleCreateGoal()}
          >
            <Text style={styles.primaryButtonText}>{savingGoal ? 'Saving…' : 'Create goal'}</Text>
          </Pressable>
        </View>

        <Text style={styles.sectionTitle}>Your goals</Text>
        {loading ? (
          <ActivityIndicator color={theme.primary} size="large" />
        ) : goals.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>No savings goals yet</Text>
            <Text style={styles.emptyText}>Create a goal to start tracking your progress.</Text>
          </View>
        ) : (
          goals.map((goal) => {
            const progress = Math.min(100, (goal.contributed_paise / goal.target_amount_paise) * 100);
            return (
              <View key={goal.id} style={styles.goalCard}>
                <View style={styles.goalHeading}>
                  <View style={styles.goalHeadingText}>
                    <Text style={styles.goalName}>{goal.name}</Text>
                    <Text style={styles.status}>{goal.status}</Text>
                  </View>
                  <Text style={styles.percent}>{Math.floor(progress)}%</Text>
                </View>
                <View style={styles.progressTrack}>
                  <View style={[styles.progressFill, { width: `${progress}%` }]} />
                </View>
                <Text style={styles.goalAmounts}>
                  {formatMoney(goal.contributed_paise)} of {formatMoney(goal.target_amount_paise)}
                </Text>
                {goal.target_date ? <Text style={styles.targetDate}>Target date · {goal.target_date}</Text> : null}
                <View style={styles.actions}>
                  {goal.status === 'active' ? (
                    <Pressable
                      accessibilityRole="button"
                      style={styles.secondaryButton}
                      onPress={() => {
                        setContributionGoal(goal);
                        setContributionAmount('');
                      }}
                    >
                      <Text style={styles.secondaryButtonText}>Log contribution</Text>
                    </Pressable>
                  ) : null}
                  {goal.status === 'active' || goal.status === 'paused' ? (
                    <Pressable
                      accessibilityRole="button"
                      style={styles.secondaryButton}
                      onPress={() => void togglePaused(goal)}
                    >
                      <Text style={styles.secondaryButtonText}>{goal.status === 'paused' ? 'Resume' : 'Pause'}</Text>
                    </Pressable>
                  ) : null}
                  {goal.status === 'active' || goal.status === 'paused' ? (
                    <Pressable
                      accessibilityRole="button"
                      style={styles.secondaryButton}
                      onPress={() => setCancelGoal(goal)}
                    >
                      <Text style={styles.cancelGoalButtonText}>Cancel goal</Text>
                    </Pressable>
                  ) : null}
                  <Pressable
                    accessibilityRole="button"
                    style={styles.secondaryButton}
                    onPress={() => void toggleHistory(goal)}
                  >
                    <Text style={styles.secondaryButtonText}>
                      {historyGoalId === goal.id ? 'Hide history' : 'History'}
                    </Text>
                  </Pressable>
                </View>
                {historyGoalId === goal.id ? (
                  <View style={styles.historyList}>
                    {(contributionHistory[goal.id] ?? []).length === 0 ? (
                      <Text style={styles.historyEmpty}>No contributions recorded.</Text>
                    ) : (
                      (contributionHistory[goal.id] ?? []).map((contribution) => (
                        <View key={contribution.id} style={styles.historyRow}>
                          <Text style={styles.historyDate}>{contribution.contributed_at}</Text>
                          <Text style={styles.historyAmount}>{formatMoney(contribution.amount_paise)}</Text>
                        </View>
                      ))
                    )}
                  </View>
                ) : null}
              </View>
            );
          })
        )}
      </ScrollView>

      <Modal
        visible={contributionGoal !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setContributionGoal(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.sectionTitle}>Log contribution</Text>
            <Text style={styles.subtitle}>{contributionGoal?.name} · tracking only</Text>
            <Text style={styles.label}>Amount (₹)</Text>
            <TextInput
              autoFocus
              value={contributionAmount}
              onChangeText={setContributionAmount}
              keyboardType="decimal-pad"
              placeholder="0.00"
              placeholderTextColor={theme.textSecondary}
              style={styles.input}
            />
            <Pressable
              style={[styles.primaryButton, savingContribution && styles.disabledButton]}
              disabled={savingContribution}
              onPress={() => void handleContribution()}
            >
              <Text style={styles.primaryButtonText}>
                {savingContribution ? 'Saving…' : 'Save contribution'}
              </Text>
            </Pressable>
            <Pressable style={styles.cancelButton} onPress={() => setContributionGoal(null)}>
              <Text style={styles.secondaryButtonText}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <Modal
        visible={cancelGoal !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setCancelGoal(null)}
      >
        <View style={styles.confirmBackdrop}>
          <View style={styles.confirmCard}>
            <Text style={styles.sectionTitle}>Cancel savings goal?</Text>
            <Text style={styles.subtitle}>
              {cancelGoal?.name} will stop accepting contributions. Existing contribution history is retained; this does not change account balances.
            </Text>
            <Pressable
              accessibilityRole="button"
              style={[styles.destructiveButton, cancellingGoal && styles.disabledButton]}
              disabled={cancellingGoal}
              onPress={() => void handleCancelGoal()}
            >
              <Text style={styles.destructiveButtonText}>
                {cancellingGoal ? 'Cancelling…' : 'Confirm cancellation'}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              style={styles.cancelButton}
              disabled={cancellingGoal}
              onPress={() => setCancelGoal(null)}
            >
              <Text style={styles.secondaryButtonText}>Keep goal</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function createStyles(theme: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.background },
    content: { width: '100%', maxWidth: 800, alignSelf: 'center', padding: 22, paddingBottom: 48, gap: 14 },
    eyebrow: { color: theme.primary, fontSize: 11, fontWeight: '800', letterSpacing: 3, marginTop: 8 },
    title: { color: theme.text, fontSize: 30, fontWeight: '700' },
    subtitle: { color: theme.textSecondary, fontSize: 14, lineHeight: 21 },
    formCard: { backgroundColor: theme.card, borderRadius: 18, padding: 18, marginVertical: 8, borderWidth: 1, borderColor: theme.border },
    sectionTitle: { color: theme.text, fontSize: 18, fontWeight: '700' },
    label: { color: theme.text, fontSize: 13, fontWeight: '600', marginTop: 14, marginBottom: 7 },
    input: { backgroundColor: theme.background, borderColor: theme.border, borderWidth: 1, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 12, color: theme.text, fontSize: 15 },
    primaryButton: { backgroundColor: theme.primary, borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 16 },
    primaryButtonText: { color: theme.primaryForeground, fontWeight: '700', fontSize: 14 },
    disabledButton: { opacity: 0.55 },
    emptyCard: { backgroundColor: theme.card, borderRadius: 16, padding: 22, borderWidth: 1, borderColor: theme.border },
    emptyTitle: { color: theme.text, fontSize: 16, fontWeight: '700' },
    emptyText: { color: theme.textSecondary, marginTop: 6 },
    goalCard: { backgroundColor: theme.card, borderRadius: 18, padding: 18, borderWidth: 1, borderColor: theme.border, marginBottom: 12 },
    goalHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
    goalHeadingText: { flex: 1, marginRight: 12 },
    goalName: { color: theme.text, fontWeight: '700', fontSize: 17 },
    status: { color: theme.textSecondary, textTransform: 'capitalize', fontSize: 12, marginTop: 4 },
    percent: { color: theme.primary, fontWeight: '700', fontSize: 16 },
    progressTrack: { height: 8, borderRadius: 8, backgroundColor: theme.surfaceMuted, overflow: 'hidden', marginTop: 15 },
    progressFill: { height: '100%', backgroundColor: theme.primary, borderRadius: 8 },
    goalAmounts: { color: theme.text, fontWeight: '600', marginTop: 10 },
    targetDate: { color: theme.textSecondary, fontSize: 12, marginTop: 5 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 14 },
    historyList: { borderTopWidth: 1, borderTopColor: theme.border, marginTop: 14, paddingTop: 10 },
    historyRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 7 },
    historyDate: { color: theme.textSecondary, fontSize: 13 },
    historyAmount: { color: theme.text, fontSize: 13, fontWeight: '600' },
    historyEmpty: { color: theme.textSecondary, fontSize: 13, paddingVertical: 7 },
    secondaryButton: { borderWidth: 1, borderColor: theme.border, borderRadius: 10, paddingHorizontal: 13, paddingVertical: 10 },
    secondaryButtonText: { color: theme.primary, fontWeight: '700', fontSize: 13, textAlign: 'center' },
    cancelGoalButtonText: { color: theme.danger, fontWeight: '700', fontSize: 13, textAlign: 'center' },
    modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
    modalCard: { backgroundColor: theme.background, padding: 22, paddingBottom: 34, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
    confirmBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 22 },
    confirmCard: { backgroundColor: theme.background, padding: 22, borderRadius: 20, gap: 12, maxWidth: 480, width: '100%', alignSelf: 'center' },
    destructiveButton: { backgroundColor: theme.danger, borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 4 },
    destructiveButtonText: { color: theme.primaryForeground, fontWeight: '700', fontSize: 14 },
    cancelButton: { alignItems: 'center', paddingVertical: 14, marginTop: 4 },
  });
}
