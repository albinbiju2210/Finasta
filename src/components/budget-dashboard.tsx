import { PageHeader, pageScrollProps } from '@/components/page-header';
import { Lens } from '@/components/liquid';
import { palette as c, glass } from '@/constants/theme';
import { GlassScreen, FinancialSummaryCard } from '@/components/glass';
import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { SymbolView } from 'expo-symbols';
import { useCallback, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { BudgetPeriodSummary } from '@/core/budget-workflows';
import { Action, money, ui, useAccountRead } from './account-ui';
import { icons } from './category-icons';
import { Chip } from './transaction-sheet';
import { localDay } from './transaction-model';
import {
  budgetData, catalog, modes, related, room, summaryFor, usage,
  type Allocation, type Budget, type Plan,
} from './budget-model';
import { BudgetSheet, Sheet, type Task } from './budget-sheet';

type Open = (task: Task) => void;

function Loading({ failed, refresh }: { failed: boolean; refresh: () => void }) {
  return <View style={[ui.card, ui.center]}><Lens layer="row" />{failed ? <>
    <Text accessibilityRole="alert" style={ui.body}>Couldn’t load the budget. Try again.</Text>
    <Action label="Retry" onPress={refresh} />
  </> : <ActivityIndicator accessibilityLabel="Loading budget" color={c.primary} />}</View>;
}

export function BudgetDashboard({ budgetId, initialPeriod }: { budgetId?: string; initialPeriod?: string }) {
  const db = useSQLiteContext();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [choice, setChoice] = useState(budgetId);
  const [task, setTask] = useState<Task>();
  const [message, setMessage] = useState('');
  useFocusEffect(useCallback(() => () => setMessage(''), []));
  const read = useAccountRead(useCallback(() => catalog(db), [db]));
  const budgets = read.data;
  const selected = budgets?.find(b => b.id === choice) ?? (budgetId ? undefined : budgets?.[0]);
  return (
    <GlassScreen tab edges={['top', 'left', 'right']}>
      <ScrollView {...pageScrollProps} ref={scroll} contentContainerStyle={ui.page} keyboardShouldPersistTaps="handled">
        <PageHeader leading={budgetId ? <Action label="‹ Budgets" light onPress={() => router.canGoBack() ? router.back() : router.replace('/budgets')} /> :
          <Text accessibilityRole="header" style={ui.title}>Budgets</Text>}>
          {!budgetId && <Action label="+ Create budget" onPress={() => setTask({ kind: 'create' })} />}
        </PageHeader>
        {!budgetId && <Text style={ui.body}>Track spending and see what’s left for each category.</Text>}
        {!!message && <Text accessibilityLiveRegion="polite" style={ui.success}>{message}</Text>}
        {read.failed || !budgets ? <Loading {...read} /> : !selected ? (
          <View style={[ui.card, ui.center]}>
            <Lens layer="row" />
            <SymbolView name={{ ios: 'chart.pie', android: 'pie_chart', web: 'pie_chart' }} size={36} tintColor={c.primary} />
            <Text style={ui.heading}>{budgetId ? 'Budget not found' : 'No budgets yet'}</Text>
            {!budgetId && <Text style={ui.body}>Set an overall limit, then divide it into categories.</Text>}
          </View>
        ) : <>
          {!budgetId && budgets.length > 1 && (
            <View style={ui.row}>
              {budgets.map(b => <Chip key={b.id} label={b.name + (b.is_active ? '' : ' · archived')}
                selected={b.id === selected.id} onPress={() => { setChoice(b.id); setMessage(''); }} />)}
            </View>
          )}
          <PlanView key={selected.id} initialPeriod={initialPeriod} budget={selected} open={setTask} detail={!!budgetId} />
        </>}
      </ScrollView>
      {task && <BudgetSheet task={task} close={() => setTask(undefined)} saved={(text, id) => {
        setTask(undefined);
        setMessage(text);
        setChoice(id);
        read.refresh();
        scroll.current?.scrollTo({ y: 0, animated: false });
      }} />}
    </GlassScreen>
  );
}

function PlanView({ budget, open, detail, initialPeriod }: { initialPeriod?: string; budget: Budget; open: Open; detail: boolean }) {
  const db = useSQLiteContext();
  const read = useAccountRead(useCallback(() => budgetData(db, budget), [db, budget]));
  const [picked, setPicked] = useState(initialPeriod);
  const plan = read.data;
  if (!plan || read.failed) return <Loading {...read} />;
  const { periods } = plan;
  const index = Math.max(0, periods.findIndex(p => p.id === picked));
  const period = periods[index];
  const active = periods.find(p => p.status === 'active');
  const today = localDay();
  const current = periods.find(p => p.period_start <= today && p.period_end >= today);
  const status = !period ? '' : period.status === 'closed' ? 'Closed' :
    period.period_start > today ? 'Upcoming' : current ? 'Current' : 'Past';
  const editable = !!budget.is_active && !!period && active?.id === period.id && period.period_end >= today;
  return <>
    <PageHeader leading={
      <View style={ui.group}>
        <Text style={ui.heading} accessibilityRole="header">{budget.name}</Text>
        <Text style={ui.meta}>{budget.is_active ? '' : 'Archived · '}{budget.period_type.toUpperCase()} · {budget.is_recurring ? 'Repeating' : 'One-time'}</Text>
      </View>
    }>
      {!detail && <Action light label="Details  ↗" onPress={() => router.push({
        pathname: '/budgets/[budgetId]', params: { budgetId: budget.id, period: period?.id },
      })} />}
    </PageHeader>
    {period ? <>
      <View style={ui.group}>
        <Text style={ui.name}>{period.period_start} – {period.period_end} · {status}</Text>
        <View style={[ui.row, ui.between]}>
          <Action light label="‹ Prev" disabled={!periods[index + 1]} onPress={() => setPicked(periods[index + 1].id)} />
          <Action light label={current ? 'Current' : 'Latest'} disabled={period.id === (current ?? periods[0]).id}
            onPress={() => setPicked(current?.id)} />
          <Action light label="Next ›" disabled={!index} onPress={() => setPicked(periods[index - 1].id)} />
        </View>
      </View>
      {!current && <Text style={ui.meta}>No saved period covers today. Showing a saved period for review.</Text>}
      <PeriodView key={period.id} plan={plan} periodId={period.id} editable={editable} open={open} />
    </> : <Text style={ui.body}>No saved periods for this budget.</Text>}
    <View style={ui.card}>
      <Lens layer="row" />
      <Text style={ui.name}>Budget settings</Text>
      <Text style={ui.body}>Rollover policy · {budget.rollover_mode}</Text>
      <Text style={ui.meta}>{budget.is_recurring ? modes[budget.rollover_mode] : 'This budget ends after one period.'}</Text>
      <View style={ui.row}>
        {editable && <Action light label="Edit budget" onPress={() => open({ kind: 'edit', plan })} />}
        <Action light label={budget.is_active ? 'Archive' : 'Unarchive'} onPress={() => open({ kind: 'archive', plan })} />
      </View>
    </View>
  </>;
}

function PeriodView({ plan, periodId, editable, open }: { plan: Plan; periodId: string; editable: boolean; open: Open }) {
  const db = useSQLiteContext();
  const read = useAccountRead(useCallback(() => summaryFor(db, plan, periodId), [db, plan, periodId]));
  const [selected, setSelected] = useState<Allocation>();
  const summary = read.data;
  if (read.failed || !summary) return <Loading {...read} />;
  const { overallLimitPaise: limit, overallRolloverInPaise: carry, overallSpentPaise: spent, overallRemainingPaise: left } = summary;
  const stats = usage(limit, carry, spent);
  const categories = summary.allocations.filter(a => a.categoryId !== null);
  const allocated = categories.reduce((sum, a) => sum + a.limitPaise, 0);
  const available = editable && plan.overall ? room(plan.children, plan.overall.limit_paise) : limit - allocated;
  return <>
    <FinancialSummaryCard>
      <View style={[ui.row, ui.between]}>
        <Text style={[ui.body, ui.white]}>{left < 0 ? 'Over budget by' : 'Remaining budget'}</Text>
        <Text style={[ui.meta, ui.white, ui.badge]}>{stats.status}</Text>
      </View>
      <Text style={ui.total} numberOfLines={1} adjustsFontSizeToFit>{money(Math.abs(left))}</Text>
      <Meter stats={stats} hero />
      <View style={[ui.row, ui.between]}>
        <Text style={[ui.body, ui.white]}>{spent < 0 ? 'Net adjustment' : 'Spent'} · {money(spent)}</Text>
            {summary.period.status === 'closed' && <Text style={[ui.body,ui.white]}>Spending is locked. You cannot add, edit or delete expenses in this period. Late personal interest follows its posting period.</Text>}
            {!!summary.lateInterestPaise && <Text style={[ui.body,ui.white]}>Late interest {money(summary.lateInterestPaise)} excluded from this closed period. It uses the posting day where covered.</Text>}
            {!!summary.appliedInterestPaise && <Text style={[ui.body,ui.white]}>Includes late interest {money(summary.appliedInterestPaise)} from an earlier period.</Text>}
        <Text style={[ui.body, ui.white]}>{stats.percent} used</Text>
      </View>
      <View style={s.divider}>
        <Pair label="Base allocation" value={limit} hero />
        <Pair label="Rollover in" value={carry} hero />
        <Pair label="Total available" value={stats.available} hero />
      </View>
    </FinancialSummaryCard>
    <Text style={ui.meta}>Available funds include the base allocation plus rollover. Category rollover stays within the budget and is never added to the total again.</Text>
    <PageHeader leading={<Text accessibilityRole="header" style={ui.heading}>Categories</Text>}>
      {editable && <Action label="+ Allocate" onPress={() => open({ kind: 'allocate', plan, periodId })} />}
    </PageHeader>
    <Text style={ui.body}>{money(allocated)} allocated · {money(available)} unallocated before rollover</Text>
    {!categories.length && <View style={ui.card}><Lens layer="row" />
      <Text style={ui.name}>No category allocations</Text>
      <Text style={ui.body}>Expenses still count toward the overall limit.</Text>
    </View>}
    {editable && plan.children.filter(a => !categories.some(c => c.id === a.id)).map(item => (
      <View key={item.id} style={ui.card}>
        <Lens layer="row" />
        <Text style={ui.name}>{item.name} · {money(item.limit_paise)}</Text>
        <Text style={ui.meta}>No active snapshot. Review and save the allocation to restore it.</Text>
        <Action label="Edit allocation" onPress={() => open({ kind: 'allocate', plan, periodId, item })} />
      </View>
    ))}
    <View style={s.grid}>
      {categories.map((item, i) => {
        const icon = icons[item.categoryId as keyof typeof icons] ?? 'sell';
        const u = usage(item.limitPaise, item.rolloverInPaise, item.spentPaise);
        return (
          <Pressable key={item.id ?? i} accessibilityRole="button" onPress={() => setSelected(item)}
            style={({ pressed }) => [ui.card, s.category, pressed && ui.dim]}>
              <Lens layer="row" />
            <View style={ui.row}>
              <View style={[ui.icon, s.icon]}>
                <SymbolView name={{ ios: 'tag', web: icon, android: icon }} size={20} tintColor={c.accent} />
              </View>
              <Text style={[ui.flex, ui.name]}>{item.name}</Text>
              <Text style={[ui.meta, { color: tone(u) }]}>{u.status} ›</Text>
            </View>
            <Text style={ui.heading}>{money(Math.abs(item.remainingPaise))} {item.remainingPaise < 0 ? 'over' : 'left'}</Text>
            <Meter stats={u} />
            <View style={[ui.row, ui.between]}>
              <Text style={ui.meta}>{money(item.spentPaise)} spent of {money(u.available)}</Text>
              <Text style={ui.meta}>{u.percent}</Text>
            </View>
            {!!item.rolloverInPaise && <Text style={ui.meta}>Base {money(item.limitPaise)} · Rollover {money(item.rolloverInPaise)}</Text>}
          </Pressable>
        );
      })}
    </View>
    {selected && <CategorySheet summary={summary} item={selected} close={() => setSelected(undefined)}
      manage={editable ? kind => {
        const item = plan.children.find(c => c.id === selected.id);
        if (item) { setSelected(undefined); open({ kind, plan, item, periodId }); }
      } : undefined} />}
  </>;
}

type Stats = ReturnType<typeof usage>;
function tone(stats: Stats) {
  return stats.status === 'Over budget' ? c.danger : stats.status === 'Near limit' || stats.status === 'At limit' ? c.warning : c.success;
}

function Meter({ stats, hero }: { stats: Stats; hero?: boolean }) {
  return <View style={[s.track, hero && s.trackHero]} accessibilityRole="progressbar" accessibilityLabel={stats.status}
    accessibilityValue={{ text: stats.percent }}>
    <View style={[s.bar, { width: `${stats.fill}%`, backgroundColor: hero && stats.status === 'On track' ? c.accent : tone(stats) }]} />
  </View>;
}

function Pair({ label, value, hero }: { label: string; value: number; hero?: boolean }) {
  return <View style={[ui.row, ui.between]}>
    <Text style={[ui.body, hero && ui.white]}>{label}</Text>
    <Text style={[ui.name, hero && ui.white]}>{money(value)}</Text>
  </View>;
}

function CategorySheet({ summary, item, close, manage }: {
  summary: BudgetPeriodSummary; item: Allocation; close: () => void;
  manage?: (kind: 'allocate' | 'remove') => void;
}) {
  const db = useSQLiteContext();
  const read = useAccountRead(useCallback(() => related(db, summary, item.categoryId!), [db, summary, item]));
  const stats = usage(item.limitPaise, item.rolloverInPaise, item.spentPaise);
  return (
    <Sheet title={item.name} close={close}>
      <Text style={ui.body}>{summary.period.period_start} – {summary.period.period_end} · {summary.period.status}</Text>
      <Pair label="Base allocation" value={item.limitPaise} />
      <Pair label="Rollover in" value={item.rolloverInPaise} />
      <Pair label="Total available" value={stats.available} />
      <Pair label={'Spent · ' + stats.percent} value={item.spentPaise} />
      <Meter stats={stats} />
      <Pair label={item.remainingPaise < 0 ? 'Over budget by' : 'Remaining'} value={Math.abs(item.remainingPaise)} />
      {manage && item.id && <View style={ui.row}>
        <Action label="Edit allocation" onPress={() => manage('allocate')} />
        <Action destructive label="Remove" onPress={() => manage('remove')} />
      </View>}
      <Text style={ui.heading}>Related expenses</Text>
      {read.failed || !read.data ? <Loading {...read} /> : !read.data.totals ? <Text style={ui.error}>Check payment links before reviewing expenses.</Text> :
        !read.data.count ? <Text style={ui.body}>No expenses in this category for the period.</Text> :
        read.data.sections.map(day => <View key={day.title} style={ui.group}>
          <Text style={ui.meta}>{day.title}</Text>
          {day.data.map(row => <View key={row.id} style={ui.group}>
            <Pair label={row.description} value={row.reported_paise} />
            <Text style={ui.meta}>{row.account_name}{row.amount_paise !== row.reported_paise ? ' · Interest only' : ''}</Text>
          </View>)}
        </View>)}
    </Sheet>
  );
}

const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  category: { flexGrow: 1, flexShrink: 1, flexBasis: 310, maxWidth: '100%' },
  divider: { borderTopColor: c.rim, borderTopWidth: 1, paddingTop: 12, gap: 8 },
  icon: { backgroundColor: c.backgroundSelected },
  track: glass.track,
  trackHero: { backgroundColor: c.rim },
  bar: { height: '100%', borderRadius: 8 },
});
