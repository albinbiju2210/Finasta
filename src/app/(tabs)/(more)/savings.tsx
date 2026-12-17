import { PageHeader, pageScrollProps } from '@/components/page-header';
import { GlassGroup } from '@/components/glass-motion';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { SymbolView } from 'expo-symbols';
import { useCallback, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Action, money, ui } from '@/components/account-ui';
import { FinancialSummaryCard, GlassCard, GlassChoice, GlassScreen } from '@/components/glass';
import { goalState, savingsProgress, savingsSummary } from '@/components/savings-model';
import { SavingsSheet, type SavingsTask } from '@/components/savings-sheet';
import { localDay } from '@/components/transaction-model';
import { glass, palette as c } from '@/constants/theme';
import { listSavingsGoals, type SavingsGoal } from '@/core/savings-goals';

const icons = {
  Goal: { ios: 'target', android: 'flag', web: 'flag' },
  Travel: { ios: 'airplane', android: 'flight', web: 'flight' },
  Home: { ios: 'house', android: 'home', web: 'home' },
  Study: { ios: 'book', android: 'school', web: 'school' },
  Reserve: { ios: 'shield', android: 'shield', web: 'shield' },
} as const;
const groups = ['Current', 'Finished', 'Archived'] as const;
type Group = typeof groups[number];
function groupFor(goal: SavingsGoal): Group {
  if (goal.archived) return 'Archived';
  return goal.status === 'active' || goal.status === 'paused' ? 'Current' : 'Finished';
}

function Meter({ fraction, percent, label }: { fraction: number; percent: number; label: string }) {
  return <View style={glass.track} accessibilityRole="progressbar" accessibilityLabel={label}
    accessibilityValue={{ min: 0, max: 100, now: percent }}>
    <View style={[s.fill, { width: `${fraction * 100}%` }]} />
  </View>;
}

function Figure({ label, amount }: { label: string; amount: number }) {
  return <View style={s.figure}>
    <Text style={ui.meta}>{label}</Text>
    <Text style={ui.name}>{money(amount)}</Text>
  </View>;
}

function Overview({ totals }: { totals: ReturnType<typeof savingsSummary> }) {
  if (!totals) return <GlassCard>
    <Text accessibilityRole="alert" style={ui.error}>Combined totals exceed the supported range. See individual goals below.</Text>
  </GlassCard>;
  return <FinancialSummaryCard>
    <View style={[ui.row, ui.between]}>
      <Text style={ui.body}>Saved in active goals</Text>
      <Text style={[ui.name, ui.badge]}>{totals.percent}%</Text>
    </View>
    <Text style={ui.total} numberOfLines={1} adjustsFontSizeToFit>{money(totals.saved)}</Text>
    <Meter {...totals} label="Overall savings progress" />
    <View style={ui.row}>
      <Figure label="Target" amount={totals.target} />
      <Figure label="Remaining" amount={totals.remaining} />
    </View>
    <View style={[ui.row, ui.between, s.divider]}>
      <Text style={ui.body}>{totals.active} active</Text>
      <Text style={ui.body}>{totals.completed} completed</Text>
    </View>
  </FinancialSummaryCard>;
}

function GoalCard({ goal, open }: { goal: SavingsGoal; open: (task: SavingsTask) => void }) {
  const progress = savingsProgress(goal.contributed_paise, goal.target_amount_paise);
  const state = goalState(goal, localDay());
  const details = () => open({ kind: 'details', goal });
  return <GlassCard style={s.card}>
    <Pressable accessibilityRole="button" accessibilityLabel={'Details for ' + goal.name}
      onPress={details} style={({ pressed }) => [s.content, pressed && ui.dim]}>
      <View style={ui.row}>
        <View style={[ui.icon, s.icon]}>
          <SymbolView name={icons[goal.icon]} size={21} tintColor={c.text} />
        </View>
        <View style={ui.flex}>
          <Text style={ui.heading}>{goal.name}</Text>
          <Text style={[ui.meta, state === 'Overdue' && s.overdue, state === 'Completed' && s.done]}>
            {goal.archived ? 'Archived · ' : ''}{state}
          </Text>
        </View>
        <Text style={ui.name}>{progress.percent}%</Text>
      </View>
      <View style={ui.row}>
        <Figure label="Saved" amount={goal.contributed_paise} />
        <Figure label="Target" amount={goal.target_amount_paise} />
      </View>
      <Meter {...progress} label={goal.name + ' progress'} />
      <View style={[ui.row, ui.between]}>
        <Text style={ui.body}>{money(progress.remaining)} remaining</Text>
        {goal.target_date && <Text style={ui.meta}>Due {goal.target_date}</Text>}
      </View>
    </Pressable>
    <View style={[ui.row, ui.between]}>
      <Action light label="Details" onPress={details} />
      {goal.archived ? <Action label="Restore" onPress={() => open({ kind: 'restore', goal })} /> :
        goal.status === 'active' ? <Action label="Log contribution" onPress={() => open({ kind: 'contribute', goal })} /> :
        goal.status === 'paused' && <Action label="Resume" onPress={() => open({ kind: 'resume', goal })} />}
    </View>
  </GlassCard>;
}

type Snapshot = { goals: SavingsGoal[]; totals: ReturnType<typeof savingsSummary> };

export default function SavingsScreen() {
  const db = useSQLiteContext();
  const [data, setData] = useState<Snapshot>();
  const [group, setGroup] = useState<Group>('Current');
  const [task, setTask] = useState<SavingsTask>();
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);
  const sequence = useRef(0);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const load = useCallback(async (updatedId?: string) => {
    const ticket = ++sequence.current;
    setError(false);
    try {
      const goals = await listSavingsGoals(db);
      if (sequence.current !== ticket) return;
      const updated = goals.find(goal => goal.id === updatedId);
      if (updated) setGroup(groupFor(updated));
      setData({ goals, totals: savingsSummary(goals) });
    } catch {
      if (sequence.current === ticket) setError(true);
    }
  }, [db]);
  useFocusEffect(useCallback(() => {
    void load();
    return () => { sequence.current++; };
  }, [load]));
  const visible = data?.goals.filter(goal => groupFor(goal) === group) ?? [];

  return <GlassScreen tab edges={['left', 'right']}>
    <ScrollView {...pageScrollProps} ref={scroll} contentContainerStyle={ui.page} keyboardShouldPersistTaps="handled">
      <PageHeader leading={<Text accessibilityRole="header" style={[ui.title, s.title]}>Savings goals</Text>}>
        <Action label="+ New goal" onPress={() => setTask({ kind: 'create' })} disabled={!data || error} />
      </PageHeader>
      {!!message && <Text accessibilityLiveRegion="polite" style={ui.success}>{message}</Text>}
      {error ? <GlassCard>
        <Text accessibilityRole="alert" style={ui.error}>Could not refresh savings. Reload before making another change.</Text>
        <Action label="Reload" onPress={() => void load()} />
      </GlassCard> : !data ? <ActivityIndicator accessibilityLabel="Loading goals" color={c.text} /> : <>
        <Overview totals={data.totals} />
        <Text style={ui.meta}>Only recorded contributions count. Tracking savings leaves account balances unchanged.</Text>
        {data.goals.length > 0 && <GlassGroup style={s.filters}>
          {groups.map(item => <GlassChoice key={item} label={item} selected={item === group}
            onPress={() => { setGroup(item); setMessage(''); }} />)}
        </GlassGroup>}
        {!visible.length ? <GlassCard style={ui.center}>
          <SymbolView name={icons.Goal} size={32} tintColor={c.text} />
          <Text style={ui.heading}>{!data.goals.length ? 'Your first savings goal' : 'No ' + group.toLowerCase() + ' goals'}</Text>
          <Text style={[ui.body, s.center]}>{group === 'Current' ? 'Set a target and track each amount you put aside.' :
            group === 'Finished' ? 'Completed and cancelled goals appear here.' : 'Archived goals keep their contribution history.'}</Text>
        </GlassCard> : visible.map(goal => <GoalCard key={goal.id} goal={goal} open={setTask} />)}
      </>}
    </ScrollView>
    {task && <SavingsSheet task={task} close={() => setTask(undefined)} saved={(text, id) => {
      setTask(undefined);
      setMessage(text);
      setData(undefined);
      scroll.current?.scrollTo({ y: 0, animated: false });
      void load(id);
    }} />}
  </GlassScreen>;
}

const s = StyleSheet.create({
  title: { fontSize: 26, letterSpacing: -0.8 },
  fill: { height: '100%', backgroundColor: c.success, borderRadius: 8 },
  divider: { paddingTop: 12, borderTopWidth: 1, borderTopColor: c.border },
  figure: { flexGrow: 1, flexBasis: 114, gap: 4 },
  icon: { backgroundColor: c.highlight },
  card: { padding: 18, gap: 14 },
  content: { gap: 14 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  overdue: { color: c.danger, fontWeight: '600' },
  done: { color: c.success, fontWeight: '600' },
  center: { textAlign: 'center' },
});
