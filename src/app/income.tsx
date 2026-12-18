import { PageHeader, pageScrollProps } from '@/components/page-header';
import { GlassGroup } from '@/components/glass-motion';
import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Action, money, ui, useAccountRead } from '@/components/account-ui';
import { percent, progressWidth } from '@/components/analytics-model';
import { FinancialSummaryCard, GlassCard, GlassChoice, GlassScreen } from '@/components/glass';
import { frequency, incomeDashboard, type Selection } from '@/components/income-model';
import { IncomeSheet, Pages, type Mode } from '@/components/income-sheet';
import { glass, palette as c } from '@/constants/theme';

function Metric({ label, amount }: { label: string; amount: number }) {
  return <View style={[ui.row, ui.between]}>
    <Text style={ui.body}>{label}</Text>
    <Text style={[ui.name, { maxWidth: '100%' }]}>{money(amount)}</Text>
  </View>;
}

function Progress({ actual, expected, target }: { actual: number; expected: number; target?: boolean }) {
  return <View style={ui.group}>
    <View style={glass.track}>
      <View style={{ height: 8, backgroundColor: c.success, borderRadius: 4, width: `${progressWidth(actual, expected)}%` }} />
    </View>
    {actual < 0 && <Text style={ui.meta}>Interest corrections reduced recorded income below zero.</Text>}
    <Text style={ui.meta}>{percent(actual, expected)} of {target ? 'target' : 'estimate'} · All recorded income</Text>
  </View>;
}

const views = ['Plans', 'Schedule', 'History', 'Targets'] as const;
const groups = ['All', 'Active', 'Completed', 'Inactive', 'Archived'] as const;

export default function IncomePlansScreen() {
  const router = useRouter();
  const [selection, select] = useState<Selection>(0);
  const [revision, reload] = useState(0);
  const [notice, notify] = useState('');
  const [view, choose] = useState<typeof views[number]>('Plans');
  const month = typeof selection === 'number' ? selection : 0;
  return <GlassScreen>
    <ScrollView {...pageScrollProps} contentContainerStyle={ui.page}>
      <PageHeader leading={<Text accessibilityRole="header" style={ui.title}>Income plans</Text>}>
        <GlassChoice label="‹ Back" selected={false} onPress={() => router.canGoBack() ? router.back() : router.replace('/')} />
      </PageHeader>
      <GlassGroup style={ui.row}>
        <GlassChoice label="This month" selected={selection === 0} onPress={() => select(0)} />
        <GlassChoice label="Month to date" selected={selection === 'to date'} onPress={() => select('to date')} />
        <GlassChoice label="Last 12 months" selected={selection === 'history'} onPress={() => select('history')} />
      </GlassGroup>
      {!!notice && <Text accessibilityLiveRegion="polite" style={ui.success}>{notice}</Text>}
      <Dashboard key={selection + '-' + revision} selection={selection}
        move={delta => select(month + delta)} view={view} choose={choose}
        saved={message => { notify(message); reload(n => n + 1); }} />
    </ScrollView>
  </GlassScreen>;
}

function Dashboard({ selection, move, view, choose, saved }: {
  selection: Selection; move: (delta: number) => void; view: typeof views[number];
  choose: (view: typeof views[number]) => void; saved: (message: string) => void;
}) {
  const db = useSQLiteContext();
  const [mode, open] = useState<Mode>();
  const [group, filter] = useState<typeof groups[number]>('All');
  const { data, failed, refresh } = useAccountRead(useCallback(() => incomeDashboard(db, selection), [db, selection]));
  if (failed) return <GlassCard>
    <Text accessibilityRole="alert" style={ui.error}>Couldn’t load income plans. Try another period or refresh.</Text>
    <Action label="Retry" onPress={refresh} />
  </GlassCard>;
  if (!data) return <ActivityIndicator accessibilityLabel="Loading income plans" />;
  const { from, to, today, rows, report, difference, remaining, targets } = data;
  return <>
    <FinancialSummaryCard>
      <View style={[ui.row, ui.between]}>
        <GlassChoice label="‹ Prev" selected={false} onPress={() => move(-1)} />
        <Text style={ui.name}>{typeof selection === 'number' ? from.slice(0, 7) : 'Today'}</Text>
        <GlassChoice label="Next ›" selected={false} onPress={() => move(1)} />
      </View>
      <Text style={ui.meta}>{from} – {to}</Text>
      {report && difference !== null && remaining !== null ? <>
        <Text style={ui.body}>Estimated income</Text>
        <Text style={[ui.total, report.expectedPaise >= 100000000 && { fontSize: report.expectedPaise >= 1e12 ? 18 : 24 }]}>{money(report.expectedPaise)}</Text>
        <Metric label="Recorded income" amount={report.actualPaise} />
        {report.expectedPaise > 0 ? <>
          <Progress actual={report.actualPaise} expected={report.expectedPaise} />
          <Metric label={difference > 0 ? 'Above estimate' : 'Gap to estimate'} amount={difference > 0 ? difference : remaining} />
        </> : <Text style={ui.meta}>No forecast to compare for this period.</Text>}
      </> : <>
        <Text accessibilityRole="alert" style={ui.error}>Totals unavailable. Check the amounts and selected period. You can still manage sources.</Text>
        <Action light label="Retry report" onPress={refresh} />
      </>}
      <Text style={ui.meta}>Estimates never change balances. Recorded income includes unclassified entries and excludes credit accounts. Link receipts in plan details.</Text>
      <Action label="+ Add plan" onPress={() => open({ action: 'New plan' })} />
    </FinancialSummaryCard>
    <GlassGroup style={ui.row}>{views.map(key => <GlassChoice key={key} label={key} selected={key === view} onPress={() => choose(key)} />)}</GlassGroup>
    {view === 'Plans' && <>
      <Text style={ui.heading}>Income sources</Text>
      <GlassGroup style={ui.row}>{groups.map(key => <GlassChoice key={key}
        label={key + ' · ' + (key === 'All' ? rows.length : rows.filter(r => r.state === key).length)}
        selected={group === key} onPress={() => filter(key)} />)}</GlassGroup>
      <Text style={ui.meta}>Status today · Completed means the schedule ended, regardless of payment.</Text>
      <Pages key={group} items={rows.filter(r => group === 'All' || group === r.state)}
        empty={rows.length ? 'No plans in this group.' : 'No income plans yet. Add a source to start forecasting.'}
        render={({ plan, state }) => <GlassCard key={plan.id}>
          <View style={[ui.row, ui.between]}>
            <Text style={ui.heading}>{plan.name}</Text>
            <Text style={[ui.meta, ui.badge]}>{state}</Text>
          </View>
          <Metric label={plan.income_type + ' · ' + frequency(plan)} amount={plan.expected_amount_paise} />
          <Text style={ui.meta}>{plan.start_date}{frequency(plan) === 'One time' ? '' : ' – ' + (plan.end_date ?? 'ongoing')}
            {plan.frequency === 'irregular' ? ' · No forecast' : ''}</Text>
          <Action light label="View details" onPress={() => open({ action: 'Details', plan })} />
        </GlassCard>} />
    </>}
    {view === 'Schedule' && (['upcoming', 'past'] as const).map(key => <GlassCard key={key}>
      <Text style={ui.heading}>{key === 'upcoming' ? 'Today and upcoming' : 'Past expected dates'}</Text>
      <Text style={ui.meta}>{key === 'upcoming' ? 'Next estimate per source in this range.' :
        'Latest estimate per source in this range. Overdue amounts are unknown without linked receipts.'}</Text>
      <Pages items={data[key]} empty="No dates in this period." render={({ plan, date, count }) =>
        <View style={ui.group} key={plan.id+date}>
          <Metric label={plan.name} amount={plan.expected_amount_paise} />
          <Text style={ui.meta}>{date} · {count} {count === 1 ? 'occurrence' : 'occurrences'} · Amount per date</Text>
          <Action light label="View dates" onPress={() => open({ action: 'Details', plan:rows.find(r=>r.plan.id===plan.id)!.plan })} />
        </View>} />
    </GlassCard>)}
    {view === 'History' && !report && <Text style={ui.error}>History unavailable for this period.</Text>}
    {view === 'History' && report && <>
      <GlassCard>
        <Text style={ui.heading}>Monthly comparison</Text>
        <Text style={ui.meta}>Earlier dates use saved plan terms. Recorded amounts include archived accounts.</Text>
        <Pages items={[...report.months].reverse()} empty="No months." render={m => <View key={m.month} style={ui.group}>
          <Text style={ui.name}>{m.month}</Text>
          <Metric label="Estimated" amount={m.expectedPaise} />
          <Metric label="Recorded" amount={m.actualPaise} />
          {m.expectedPaise > 0 && <Progress actual={m.actualPaise} expected={m.expectedPaise} />}
        </View>} />
      </GlassCard>
      <GlassCard>
        <Text style={ui.heading}>Recorded by category</Text>
        <Pages items={report.byCategory} empty="No recorded income." render={item =>
          <Metric key={JSON.stringify(item.categoryId)} label={item.categoryName} amount={item.amountPaise} />} />
      </GlassCard>
    </>}
    {view === 'Targets' && <GlassCard>
      <PageHeader leading={<Text style={ui.heading}>Targets active today</Text>}>
        <Action label="+ Add target" onPress={() => open({ action: 'New target' })} />
      </PageHeader>
      <Text style={ui.meta}>Each target uses recorded income within its own dates, independent of the filter.</Text>
      {!targets ? <Action label="Targets unavailable · Retry" light onPress={refresh} /> : <Pages items={targets} empty="No targets apply today." render={t => <View key={t.id} style={ui.group}>
        <Metric label={t.name} amount={t.targetAmountPaise} />
        <Text style={ui.meta}>{t.periodType} · {t.startDate} – {t.endDate}</Text>
        <Metric label="Recorded" amount={t.actualAmountPaise} />
        <Progress target actual={t.actualAmountPaise} expected={t.targetAmountPaise} />
      </View>} />}
    </GlassCard>}
    {mode && <IncomeSheet mode={mode} today={today} from={from} to={to} close={() => open(undefined)}
      saved={message => { if (mode.action === 'New plan') choose('Plans'); saved(message); }} />}
  </>;
}
