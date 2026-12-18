import { EmiActions } from '@/components/emi-actions';
import { ChangeHistory } from '@/components/change-history';
import { PageHeader, pageScrollProps } from '@/components/page-header';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Action, money, ui, useAccountRead } from '@/components/account-ui';
import { cycles, details, kinds, type Detail } from '@/components/commitment-model';
import { CommitmentSheet, type Task } from '@/components/commitment-sheet';
import { Loading, Pair, Progress, Tag } from '@/components/commitment-ui';
import { FinancialSummaryCard, GlassCard, GlassChoice, GlassScreen } from '@/components/glass';
import { palette as c } from '@/constants/theme';

function Schedule({ data }: { data: Detail }) {
  const [all, setAll] = useState(false);
  const [limit, setLimit] = useState(8);
  const rows = all ? data.schedule : data.schedule.filter(row => !row.complete);
  return <GlassCard>
    <Text style={ui.heading}>Repayment schedule</Text>
    <View style={ui.row}>
      <GlassChoice selected={!all} label="Remaining" onPress={() => setAll(false)} />
      <GlassChoice selected={all} label="All" onPress={() => setAll(true)} />
    </View>
    {!rows.length && <Text style={ui.body}>No installments remaining.</Text>}
    {rows.slice(0, limit).map(row => {
      const due = row === data.next ? data.item.next_due_date : row.due;
      return <View key={row.installment} style={s.section}>
        <View style={[ui.row, ui.between]}>
          <Text style={ui.name}>Installment {row.installment}</Text>
          <Text style={[ui.meta, ui.badge]}>{row.complete ? 'Paid' : row.paid ? 'Partial' :
            row === data.next ? 'Next' : 'Unpaid'}</Text>
        </View>
        {!!due && <Text style={ui.meta}>Due {due}</Text>}
        <Pair label="Scheduled" value={money(row.emiPaise)} />
        <Pair label="Principal" value={money(row.principalPaidPaise)} />
        <Pair label="Interest" value={money(row.interestPaise)} />
        <Pair label="Applied" value={money(row.paid)} />
        <Pair label="Scheduled balance" value={money(row.closingPrincipalPaise)} />
      </View>;
    })}
    {rows.length > limit && <Action light label="Show more" onPress={() => setLimit(limit + 8)} />}
    <Text style={ui.meta}>Only recorded due dates are shown. Scheduled balances assume each installment is paid in full.</Text>
  </GlassCard>;
}

function History({ data,saved }: { data: Detail;saved:(s:string)=>void }) {
  const [limit, setLimit] = useState(8);
  return <GlassCard>
    <Text style={ui.heading}>Payment history</Text>
    {!data.payments.length && <Text style={ui.body}>No payments recorded yet.</Text>}
    {data.payments.slice(0, limit).map(p => <View key={p.id} style={s.section}>
      <Pair label={p.installment_number ? 'Installment ' + p.installment_number : 'Payment'} value={money(p.amount_paise)} />
      <Text style={ui.meta}>Recorded · {p.paid_at.slice(0, 10)}{p.due_date ? ' · Due ' + p.due_date : ''}</Text>
      {p.installment_number !== null && <>
        <Pair label="Principal" value={money(p.principal_paid_paise)} />
        <Pair label="Interest" value={money(p.interest_paid_paise)} />
      </>}
      {p.unapplied_paise > 0 && <Pair label="Unapplied at payment" value={money(p.unapplied_paise)} />}
      {p.manually_allocated_paise > 0 && <Pair label="Allocated later" value={money(p.manually_allocated_paise)} />}
      {p.allocated.map((a, i) => <View key={i} style={ui.group}>
        <Text style={ui.meta}>Manual allocation · Installment {a.installment_number}</Text>
        <Pair label="Principal" value={money(a.principal_paid_paise)} />
        <Pair label="Interest" value={money(a.interest_paid_paise)} />
      </View>)}
      {p.unapplied_paise > 0 && <Pair label="Still unapplied" value={money(p.available)} />}
      <EmiActions data={data} p={p} saved={saved}/>
      {!!p.notes && <Text style={ui.body}>{p.notes}</Text>}
    </View>)}
    <Text style={ui.meta}>Correct the latest eligible payment first. Older payments without a saved schedule and card payments are protected.</Text>
    <ChangeHistory revision={data} kind={'emi:'+data.item.id} entry={data.item.id}/>
    {data.payments.length > limit && <Action light label="More payments" onPress={() => setLimit(limit + 8)} />}
  </GlassCard>;
}

export default function CommitmentDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const db = useSQLiteContext();
  const { data, failed, refresh } = useAccountRead(useCallback(() => details(db, id), [db, id]));
  const [task, setTask] = useState<Task>();
  const [message, setMessage] = useState('');
  const item = data?.item;
  const loan = item?.loan;
  return <GlassScreen>
    <ScrollView {...pageScrollProps} contentContainerStyle={ui.page}>
      <PageHeader leading={<Action light label="‹ Commitments" onPress={() => router.canGoBack() ? router.back() : router.replace('/commitments')} />}>
        {item && !failed && <Action light label="Edit details" onPress={() => setTask({ kind: 'edit', item })} />}
      </PageHeader>
      {!!message && <Text style={ui.success}>{message}</Text>}
      {!data || !item || failed ? <Loading failed={failed} refresh={refresh} /> : <>
        <Text style={ui.title} accessibilityRole="header">{item.name}</Text>
        {!!item.provider && <Text style={ui.body}>{item.provider}</Text>}
        <FinancialSummaryCard>
          <View style={[ui.row, ui.between]}>
            <Text style={ui.body}>{kinds[item.commitment_type]} · {cycles[item.frequency]}</Text>
            <Tag item={item} />
          </View>
          <Text style={ui.total} numberOfLines={1} adjustsFontSizeToFit>{money(item.amount_paise)}</Text>
          <Text style={ui.body}>Next due · {item.next_due_date || 'Not scheduled'}</Text>
          <Progress item={item} />
          <Pair label="Total paid" value={money(item.paid)} />
          {!loan && item.commitment_type === 'emi' && <Pair label="Outstanding principal" value="Unknown" />}
          {loan && <Pair label="Outstanding principal" value={money(loan.outstandingPrincipalPaise)} />}
          {item.active && !data.conflict && data.next && <Action label="Record payment"
            onPress={() => router.push({ pathname: '/commitments/[id]/payment', params: { id, from: 'details' } })} />}
        </FinancialSummaryCard>
        {loan && <GlassCard>
          <Text style={ui.heading}>Loan terms</Text>
          <Pair label="Original principal" value={money(loan.principalPaise)} />
          <Pair label="Annual interest" value={loan.annualInterestRate + '% · ' + loan.interestMethod} />
          <Pair label="Term" value={loan.tenureMonths + ' months'} />
          <Pair label="Total scheduled" value={money(data.scheduled)} />
          <Pair label="Scheduled interest" value={money(data.scheduledInterest)} />
          {data.conflict && <Text style={ui.error}>
            Recorded payments and the repayment schedule need review. Check the outstanding balance before paying.
          </Text>}
        </GlassCard>}
        <History data={data} saved={s=>{setMessage(s);refresh();}}/>
        {loan && <Schedule data={data} />}
        <GlassCard>
          <Text style={ui.heading}>Commitment details</Text>
          <Pair label="Start" value={item.start_date} />
          <Pair label="End" value={item.end_date || 'Not set'} />
          {item.total_installments !== null && <Pair label="Total installments" value={String(item.total_installments)} />}
          {item.remaining_installments !== null && <Pair label="Remaining installments" value={String(item.remaining_installments)} />}
          {!!item.description && <Text style={ui.body}>{item.description}</Text>}
          {!loan && <Text style={ui.meta}>Reminder only. Payment recording requires a tracked EMI loan.</Text>}
          {!item.needsReview && !item.completed && <Action light label={item.active ? 'Archive' : 'Restore'}
            onPress={() => setTask({ kind: 'archive', item })} />}
        </GlassCard>
      </>}
    </ScrollView>
    {task && <CommitmentSheet task={task} close={() => setTask(undefined)} saved={text => {
      setTask(undefined); setMessage(text); refresh();
    }} />}
  </GlassScreen>;
}
const s = StyleSheet.create({
  section: { gap: 8, borderTopColor: c.border, borderTopWidth: 1, paddingTop: 14 },
});
