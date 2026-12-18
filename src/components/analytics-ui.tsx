import { GlassGroup } from '@/components/glass-motion';
import { router } from 'expo-router';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, Platform, Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { glass, palette as c } from '@/constants/theme';
import { listSavingsContributions } from '@/core/savings-goals';
import { Action, money, ui, useAccountRead } from './account-ui';
import { FinancialSummaryCard, GlassCard, GlassChoice } from './glass';
import { budgetReport, csv, percent, share, timeline, type Report, type Snapshot, type Span } from './analytics-model';
import { usage } from './budget-model';
import { savingsProgress } from './savings-model';

export const dates = ({ from, to }: Span) => from + '  –  ' + to;
const tones = { income: c.success, expense: c.danger, net: c.text };

function Row({ label, value, color = c.text }: { label: string; value: string; color?: string }) {
  return <View style={[ui.row, ui.between]}>
    <Text style={[ui.body, { maxWidth: '100%' }]}>{label}</Text><Text style={[ui.name, { color, maxWidth: '100%' }]}>{value}</Text>
  </View>;
}

function Bar({ fraction, color = c.soft }: { fraction: number; color?: string }) {
  return <View style={glass.track}>
    <View style={{ height: 8, borderRadius: 4, backgroundColor: color, width: `${100 * Math.min(1, Math.max(0, fraction))}%` }} />
  </View>;
}

function Page<T>({ items, render, empty = 'No records yet.', size = 6 }: {
  items: T[]; render: (item: T) => ReactNode; empty?: string; size?: number;
}) {
  const [start, move] = useState(0);
  const offset = start >= items.length ? 0 : start;
  if (!items.length) return <Text style={ui.meta}>{empty}</Text>;
  return <>
    {items.slice(offset, offset + size).map(render)}
    {items.length > size && <View style={[ui.row, ui.between]}>
      <GlassChoice label="Back" selected={false} disabled={!offset} onPress={() => move(offset - size)} />
      <Text style={ui.meta}>{offset + 1}–{Math.min(offset + size, items.length)} / {items.length}</Text>
      <GlassChoice label="Next" selected={false} disabled={offset + size >= items.length} onPress={() => move(offset + size)} />
    </View>}
  </>;
}

function Trend({ report, account }: { report: Report; account?: string }) {
  const { daily, span, current } = report;
  const series = account === undefined ? current.series : current.byAccount.get(account);
  const points = useMemo(() => timeline(span, daily, series), [span, daily, series]);
  const peak = points.reduce((n, p) => Math.max(n, Math.abs(p.income), Math.abs(p.expense)), 0);
  return <GlassCard>
    <Text style={ui.heading}>{daily ? 'Daily' : 'Monthly'} trend</Text>
    {!peak ? <Text style={ui.body}>No reportable amounts in this range.</Text> : <>
      <Text style={ui.meta}>Newest first · Bars show magnitude up to {money(peak)}</Text>
      <Page items={points} render={p => <View style={[ui.group, { marginVertical: 5 }]} key={p.key}>
        <Row label={p.key} value={'Net ' + money(p.net)} />
        {(['income', 'expense'] as const).map(kind => <View key={kind} style={ui.group}>
          <Row label={kind === 'income' ? 'Income' : 'Expenses'} value={money(p[kind])} color={tones[kind]} />
          <Bar color={tones[kind]} fraction={share(Math.abs(p[kind]), peak)} />
        </View>)}
      </View>} />
    </>}
  </GlassCard>;
}

export function Overview({ report, data }: { report: Report; data: Snapshot }) {
  const { current, prior, span } = report;
  const { income, expense, net } = current.total;
  const { commitments, savings, budget } = data;
  const b = budget?.selected;
  const due = commitments.upcoming.filter(r => r.commitment_type === 'emi');
  const [failed, setFailed] = useState(false);
  function download(detail: boolean) {
    try {
      setFailed(false);
      const file = new Blob([csv(report, detail)], { type: 'text/csv;charset=utf-8' });
      const link = document.createElement('a');
      link.download = 'FINASTA-' + (detail ? 'categories-' : 'summary-') + span.from + '-' + span.to + '.csv';
      link.href = URL.createObjectURL(file);
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      link.click();
    } catch { setFailed(true); }
  }
  return <>
    <FinancialSummaryCard>
      <Text style={ui.body}>Net cash flow</Text>
      <Text style={[ui.total, Math.abs(net) >= 100000000 && { fontSize: Math.abs(net) > 999999999999 ? 18 : 24 }]}>{money(net)}</Text>
      <Row label="Recorded income" value={money(income)} color={c.success} />
      <Row label="Expenses" value={money(expense)} color={c.danger} />
      <View style={[glass.track, { flexDirection: 'row' }]}>
        {[income, expense].map((n, i) => n > 0 ? <View key={i} style={{ flex: n / Math.max(income, expense),
          backgroundColor: i ? c.danger : c.success }} /> : null)}
      </View>
      {!current.series.size && <Text style={ui.body}>No activity in this range.</Text>}
      <Text style={ui.meta}>Income less expenses. Transfers and EMI principal are excluded. Account balances include other movements.</Text>
    </FinancialSummaryCard>
    {prior && span.previous && <GlassCard>
      <Text style={ui.heading}>Previous period</Text>
      <Text style={ui.meta}>{dates(span.previous)}</Text>
      <Row label="Recorded income" value={money(prior.total.income)} />
      <Row label="Expenses" value={money(prior.total.expense)} />
      <Row label="Net cash flow" value={money(prior.total.net)} />
      {Number.isSafeInteger(net - prior.total.net) && <Row label="Change in net" value={money(net - prior.total.net)} />}
    </GlassCard>}
    <GlassCard>
      <Text style={ui.heading}>Current position</Text>
      <Text style={ui.meta}>Independent of the range above</Text>
      <Row label="Available balance" value={money(data.balance)} />
      <Row label="Active goals" value={savings ? money(savings.saved) + ' · ' + savings.percent + '%' : 'Unavailable'} />
      <Row label="Outstanding principal" value={commitments.analytics.outstandingPrincipalPaise === null ? 'Unknown · incomplete EMI data' : money(commitments.analytics.outstandingPrincipalPaise)} />
      {data.personal && <>
        <Row label="I owe · personal" value={money(data.personal.owe)} />
        <Row label="Owed to me" value={money(data.personal.lent)} />
        <Action light label="Personal settlement history" onPress={() => router.push('/debts')} />
      </>}
      <Row label="Monthly EMI" value={money(commitments.monthly)} />
      <Row label="EMIs due within 30 days" value={String(due.length)} />
      {due[0] && <Text style={ui.meta}>Next · {due[0].name} · {due[0].next_due_date} · {money(due[0].amount_paise)}</Text>}
      {b && <Row label={data.budgets[0].name + ' · ' + b.period.period_start + (data.budgets[0].is_active ? '' : ' · archived')} value={b.percent + ' used'} />}
    </GlassCard>
    <Trend report={report} />
    {Platform.OS === 'web' && <GlassCard>
      <Text style={ui.heading}>Download CSV</Text>
      <Text style={ui.meta}>Selected range · Amounts in paise · Saved locally without encryption</Text>
      <Action light label="Cash flow summary" onPress={() => download(false)} />
      <Action light label="Transactions by category" onPress={() => download(true)} />
      {failed && <Text style={ui.error}>Couldn’t prepare the download.</Text>}
    </GlassCard>}
  </>;
}

export function Categories({ report }: { report: Report }) {
  const [kind, choose] = useState<'income' | 'expense'>('expense');
  const total = report.current.total[kind];
  const groups = [...report.current.groups[kind].values()].sort((a, b) => b.amount - a.amount);
  const adjusted = groups.some(item => item.amount < 0);
  return <GlassCard>
    <GlassGroup style={ui.row}>
      <GlassChoice label="Expenses" selected={kind === 'expense'} onPress={() => choose('expense')} />
      <GlassChoice label="Income" selected={kind === 'income'} onPress={() => choose('income')} />
    </GlassGroup>
    {adjusted && <Text style={ui.meta}>Negative amounts include refunds and corrections. Shares are hidden for net credits.</Text>}
    <Row label="Range total" value={money(total)} />
    {report.span.previous && <Text style={ui.meta}>Changes vs {dates(report.span.previous)}</Text>}
    <Page key={kind} items={groups} empty="No matching transactions." render={item => {
      const prior = report.prior?.groups[kind].get(item.key);
      const delta = item.amount - (prior?.amount ?? 0);
      return <View key={JSON.stringify(item.key)} style={[ui.group, { paddingVertical: 6 }]}>
        <Row label={item.name} value={money(item.amount)} />
        {!adjusted && <Bar color={tones[kind]} fraction={share(item.amount, total)} />}
        <Text style={ui.meta}>{adjusted ? 'Net' : percent(item.amount, total)} · {item.count} {item.count === 1 ? 'entry' : 'entries'}{prior ? ' · ' + (delta > 0 ? '+' : '') + money(delta) : ''}</Text>
      </View>;
    }} />
  </GlassCard>;
}

export function Accounts({ report, data }: { report: Report; data: Snapshot }) {
  const [id, choose] = useState(data.accounts[0]?.id);
  return <>
    <GlassCard>
      <Row label="Available now" value={money(data.balance)} />
      <Text style={ui.meta}>Shares use positive current balances only. Activity below uses the selected dates. Credit receipts are excluded.</Text>
      <Page items={data.accounts} render={a => {
        const n = a.current_balance_paise;
        const flow = report.current.accounts.get(a.id);
        return <View key={a.id} style={[ui.group, { paddingVertical: 6 }]}>
          <Row label={a.name + (a.archived_at ? ' · archived' : '')} value={a.type==='credit' && a.liability_paise!=null
            ? (a.liability_paise<0?'Issuer credit ':'Outstanding ')+money(Math.abs(a.liability_paise)) : money(n)} />
          {n !== null && n > 0 && <>
            <Bar fraction={share(n, data.positive)} />
            <Text style={ui.meta}>{percent(n, data.positive)} of positive balances</Text>
          </>}
          <Text style={ui.body}>Income {a.type === 'credit' ? 'excluded' : money(flow?.income ?? 0)} · Expenses {money(flow?.expense ?? 0)}</Text>
          <GlassChoice label={'Trend · ' + a.name} selected={id === a.id} onPress={() => choose(a.id)} />
        </View>;
      }} />
    </GlassCard>
    {id && <><Text style={ui.heading}>{data.accounts.find(a => a.id === id)?.name}</Text>
      <Trend report={report} account={id} key={id} /></>}
  </>;
}

function Loading({ failed, refresh }: { failed: boolean; refresh: () => void }) {
  return failed ? <Action light label="Couldn’t load · Retry" onPress={refresh} /> : <ActivityIndicator accessibilityLabel="Loading" />;
}

function Period({ id, data }: { id: string; data: Snapshot }) {
  const db = useSQLiteContext();
  const [period, select] = useState<string>();
  const read = useAccountRead(useCallback(async () => !period && id === data.budgets[0].id && data.budget
    ? data.budget : budgetReport(db, id, period), [data, db, id, period]));
  const b = read.data?.selected;
  const prior = read.data?.previous;
  if (read.failed || !read.data || (period && b && b.period.id !== period)) return <Loading {...read} />;
  if (!b) return <Text style={ui.body}>No saved period.</Text>;
  const index = read.data.periods.findIndex(p => p.id === b.period.id);
  const periods = read.data.periods;
  return <GlassCard>
    <View style={ui.row}>
      <GlassChoice label="Earlier" selected={false} disabled={!prior} onPress={() => select(prior?.period.id)} />
      <GlassChoice label="Later" selected={false} disabled={index <= 0} onPress={() => select(periods[index - 1].id)} />
    </View>
    <Text style={ui.meta}>{b.period.period_start} – {b.period.period_end} · {b.period.status}</Text>
    <Row label={b.status} value={b.percent} />
    <Bar fraction={b.fill / 100} color={b.status === 'Over budget' ? c.danger : c.success} />
    <Row label="Allocated" value={money(b.overallLimitPaise)} />
    <Row label="Rollover in" value={money(b.overallRolloverInPaise)} />
    <Row label={b.overallSpentPaise < 0 ? 'Net adjustment' : 'Spent'} value={money(b.overallSpentPaise)} />
    {!!b.lateInterestPaise && <Row label="Late interest excluded at close" value={money(b.lateInterestPaise)} />}
    {!!b.appliedInterestPaise && <Row label="Late interest included" value={money(b.appliedInterestPaise)} />}
    <Row label="Remaining" value={money(b.overallRemainingPaise)} />
    {prior && <Text style={ui.body}>Previous · {prior.period.period_start} – {prior.period.period_end} · {money(prior.overallSpentPaise)} spent ({prior.percent})</Text>}
    <Text style={ui.heading}>Category limits</Text>
    <Page items={b.allocations.filter(a => a.categoryId !== null)} render={a => {
      const u = usage(a.limitPaise, a.rolloverInPaise, a.spentPaise);
      return <View style={ui.group} key={a.id ?? a.categoryId}>
        <Row label={a.name} value={u.status + ' · ' + u.percent} />
        <Text style={ui.meta}>{money(a.spentPaise)} spent · {money(a.remainingPaise)} remaining</Text>
        <Bar fraction={u.fill / 100} color={u.status === 'Over budget' ? c.danger : c.soft} />
      </View>;
    }} />
  </GlassCard>;
}

export function Budgets({ data }: { data: Snapshot }) {
  const [id, change] = useState(data.budgets[0]?.id);
  return <>
    <GlassCard>
      <Text style={ui.heading}>Saved budget periods</Text>
      <Text style={ui.meta}>One budget at a time to avoid counting overlapping limits twice.</Text>
      <Page items={data.budgets} render={b => <GlassChoice key={b.id} selected={b.id === id}
        label={b.name + (b.is_active ? '' : ' · archived')} onPress={() => change(b.id)} />} />
    </GlassCard>
    {id && <Period key={id} data={data} id={id} />}
  </>;
}

function History({ id }: { id: string }) {
  const db = useSQLiteContext();
  const read = useAccountRead(useCallback(() => listSavingsContributions(db, id), [db, id]));
  if (read.failed || !read.data) return <Loading {...read} />;
  return <Page items={read.data} render={r => <Row key={r.id} label={r.contributed_at} value={money(r.amount_paise)} />} />;
}

export function Savings({ data }: { data: Snapshot }) {
  const [id, select] = useState(data.goals[0]?.id);
  const s = data.savings;
  return <>
    <GlassCard>
      <Text style={ui.heading}>Active goals</Text>
      <Text style={ui.meta}>Tracking only · Contributions don’t change cash flow or balances.</Text>
      {s ? <>
        <Row label="Saved" value={money(s.saved)} />
        <Bar fraction={s.fraction} color={c.success} />
        <Row label={'Target · ' + s.percent + '%'} value={money(s.target)} />
        <Row label="Still needed" value={money(s.remaining)} />
        <Text style={ui.body}>{s.active} active · {s.completed} completed · Archived goals excluded</Text>
      </> : <Text style={ui.error}>Combined amount exceeds the supported range.</Text>}
    </GlassCard>
    <GlassCard>
      <Text style={ui.heading}>All goals</Text>
      <Page items={data.goals} render={goal => {
        const p = savingsProgress(goal.contributed_paise, goal.target_amount_paise);
        return <View key={goal.id} style={ui.group}>
          <Row label={goal.name} value={goal.archived ? 'Archived' : goal.status} />
          <Text style={ui.body}>{money(goal.contributed_paise)} of {money(goal.target_amount_paise)} · {p.percent}%</Text>
          <Bar fraction={p.fraction} />
          <GlassChoice label="Contribution history" selected={id === goal.id} onPress={() => select(goal.id)} />
          {id === goal.id && <History id={id} />}
        </View>;
      }} />
    </GlassCard>
  </>;
}

export function Commitments({ data }: { data: Snapshot }) {
  const d = data.commitments;
  return <>
    <FinancialSummaryCard>
      <Text style={ui.body}>Outstanding loan principal</Text>
      <Text style={ui.heading}>{d.analytics.outstandingPrincipalPaise === null ? 'Unknown · incomplete EMI data' : money(d.analytics.outstandingPrincipalPaise)}</Text>
      <Row label="Principal paid" value={money(data.principal)} />
      <Row label="Interest paid" value={money(d.analytics.interestPaidPaise)} />
      <Row label="EMI repayments" value={money(data.repayments)} />
      <Text style={ui.meta}>Lifetime totals include archived loans. Repayments can include unapplied amounts.</Text>
    </FinancialSummaryCard>
    <GlassCard>
      <Row label="Monthly EMI" value={money(d.monthly)} />
      <Text style={ui.meta}>Entered amounts for active monthly EMIs. The last instalment may differ due to rounding.</Text>
      <Text style={ui.heading}>Overdue and next 30 days</Text>
      <Page items={[...d.overdue, ...d.upcoming]} render={r => <View key={r.id} style={ui.group}>
        <Row label={r.name} value={money(r.amount_paise)} />
        <Text style={ui.meta}>{r.next_due_date} · {r.status} · {r.commitment_type === 'emi' ? 'EMI' : 'Reminder'}</Text>
      </View>} />
    </GlassCard>
    <GlassCard>
      <Row label="Total paid across commitments" value={money(d.totalPaid)} />
      <Text style={ui.heading}>Completed · {d.completed.length}</Text>
      <Page items={d.completed} render={r => <Row key={r.id} label={r.name} value={money(r.paid)} />} />
    </GlassCard>
  </>;
}

function Achievement({ received, target }: { received: number; target: number }) {
  return <>
    <Row label="Received" value={money(received)} />
    <Bar color={c.success} fraction={share(received, target)} />
    {received < 0 && <Text style={ui.meta}>Interest corrections reduced recorded income below zero.</Text>}
        <Row label="Achievement" value={percent(received, target)} />
    {target > 0 && <Row label="Remaining" value={money(Math.max(0, target - received))} />}
  </>;
}

export function Plans({ report }: { report: Report }) {
  const { plans, current, prior, priorPlans, targets, priorTargets, span } = report;
  return <>
    <GlassCard>
      <Row label="Planned income" value={money(plans.total)} />
      <Achievement received={current.total.income} target={plans.total} />
      {priorPlans && prior && span.previous && <Text style={ui.meta}>Previous · {dates(span.previous)} · {money(priorPlans.total)} planned · {money(prior.total.income)} recorded</Text>}
    </GlassCard>
    <GlassCard>
      <Text style={ui.heading}>Plan forecasts</Text>
      <Text style={ui.meta}>Past dates use saved terms. Achievement compares all recorded income. See Income plans for linked receipts.</Text>
      <Page items={plans.items} render={p => {
        const old = priorPlans?.items.filter(item => item.id === p.id);
        return <View key={p.id+(p.effective??'')} style={ui.group}>
          <Row label={p.name} value={p.frequency === 'irregular' ? 'No forecast' : money(p.expected)} />
          {p.frequency !== 'irregular' && <Text style={ui.meta}>{p.frequency} · {p.count} × {money(p.expected_amount_paise)}{old?.length ? ' · Previous plan total ' + money(old.reduce((n,x)=>n+x.expected,0)) : ''}</Text>}
        </View>;
      }} />
    </GlassCard>
    <GlassCard>
      <Text style={ui.heading}>Income targets</Text>
      <Text style={ui.meta}>Active target windows containing the range end. Each uses its own dates.</Text>
      <Page items={targets} render={t => {
        const old = priorTargets.find(item => item.id === t.id && item.startDate !== t.startDate);
        return <View key={t.id} style={ui.group}>
          <Row label={t.name} value={money(t.targetAmountPaise)} />
          <Text style={ui.meta}>{t.startDate} – {t.endDate}</Text>
          <Achievement received={t.actualAmountPaise} target={t.targetAmountPaise} />
          {old && <Text style={ui.meta}>{old.startDate} – {old.endDate} · {money(old.actualAmountPaise)} of {money(old.targetAmountPaise)}</Text>}
        </View>;
      }} />
    </GlassCard>
  </>;
}
