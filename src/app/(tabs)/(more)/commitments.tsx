import { PageHeader, pageScrollProps } from '@/components/page-header';
import { GlassGroup } from '@/components/glass-motion';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Action, money, ui, useAccountRead } from '@/components/account-ui';
import { cycles, dashboard, kinds, type Commitment } from '@/components/commitment-model';
import { CommitmentSheet, type Task } from '@/components/commitment-sheet';
import { Loading, Pair, Progress, Tag } from '@/components/commitment-ui';
import { FinancialSummaryCard, GlassCard, GlassChoice, GlassScreen } from '@/components/glass';
import { palette as c } from '@/constants/theme';

const groups = ['Active', 'Completed', 'Archived'] as const;
function open(item: Commitment) {
  router.push({ pathname: '/commitments/[id]', params: { id: item.id } });
}

function Deadlines({ title, rows }: { title: string; rows: Commitment[] }) {
  if (!rows.length) return null;
  return <GlassCard>
    <Text style={ui.heading}>{title}</Text>
    {rows.map(item => <Pressable key={item.id} accessibilityRole="button" onPress={() => open(item)}
      style={({ pressed }) => [ui.row, ui.between, s.line, pressed && ui.dim]}>
      <View style={ui.flex}>
        <Text style={ui.name}>{item.name}</Text>
        <Text style={ui.meta}>{item.next_due_date} · {item.status}</Text>
      </View>
      <Text style={ui.name}>{money(item.amount_paise)}</Text>
    </Pressable>)}
  </GlassCard>;
}

function Card({ item, manage }: { item: Commitment; manage: (task: Task) => void }) {
  return <GlassCard style={s.card}>
    <Pressable accessibilityRole="button" accessibilityLabel={'Open ' + item.name} onPress={() => open(item)}
      style={({ pressed }) => [s.content, pressed && ui.dim]}>
      <View style={[ui.row, ui.between]}>
        <View style={ui.flex}>
          <Text style={ui.heading}>{item.name}</Text>
          {!!item.provider && <Text style={ui.body}>{item.provider}</Text>}
        </View>
        <Tag item={item} />
      </View>
      <Pair label={kinds[item.commitment_type] + ' · ' + cycles[item.frequency]} value={money(item.amount_paise)} />
      {!!item.loan && <>
        <Pair label="Original principal" value={money(item.loan.principalPaise)} />
        <Pair label="Outstanding" value={money(item.loan.outstandingPrincipalPaise)} />
        <Progress item={item} />
      </>}
      {item.payments > 0 && <Pair label="Paid to date" value={money(item.paid)} />}
      <Text style={ui.meta}>{item.needsReview ? 'Review outstanding principal' : item.completed ? 'Schedule completed' : 'Next due · ' + (item.next_due_date || 'Not scheduled')}</Text>
    </Pressable>
    <View style={[ui.row, ui.between]}>
      <Action light label="Details" onPress={() => open(item)} />
      {item.loan && item.active && <Action label="Record payment" onPress={() =>
        router.push({ pathname: '/commitments/[id]/payment', params: { id: item.id } })} />}
      {!item.needsReview && !item.completed && <Action light label={item.active ? 'Archive' : 'Restore'}
        onPress={() => manage({ kind: 'archive', item })} />}
    </View>
  </GlassCard>;
}

export default function CommitmentsScreen() {
  const db = useSQLiteContext();
  const { data, failed, refresh } = useAccountRead(useCallback(() => dashboard(db), [db]));
  const [group, setGroup] = useState<typeof groups[number]>('Active');
  const [task, setTask] = useState<Task>();
  const [notice, setNotice] = useState('');
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const rows = group === 'Active' ? data?.active : group === 'Archived' ? data?.archived : data?.completed;
  return <GlassScreen tab edges={['left', 'right']}>
    <ScrollView {...pageScrollProps} ref={scroll} contentContainerStyle={ui.page}>
      <PageHeader leading={<Text style={s.title} accessibilityRole="header">Overview</Text>}>
        <Action label="+ Add commitment" onPress={() => setTask({ kind: 'new' })} />
      </PageHeader>
      {!!notice && <Text style={ui.success} accessibilityLiveRegion="polite">{notice}</Text>}
      {!data || failed ? <Loading failed={failed} refresh={refresh} /> : <>
        <FinancialSummaryCard>
          <Text style={ui.body}>Monthly EMI obligations</Text>
          <Text style={ui.total} adjustsFontSizeToFit numberOfLines={1}>{money(data.monthly)}</Text>
          <View style={[ui.row, ui.between]}>
            <Text style={ui.meta}>{data.active.length} active</Text>
            <Text style={ui.meta}>{data.completed.length} completed</Text>
            <Text style={[ui.meta, data.overdue.length > 0 && s.late]}>{data.overdue.length} overdue</Text>
          </View>
          <View style={[ui.group, s.line]}>
            <Pair label="Outstanding principal" value={data.analytics.outstandingPrincipalPaise === null ? 'Unknown · incomplete EMI data' : money(data.analytics.outstandingPrincipalPaise)} />
            <Pair label="Total payments" value={money(data.totalPaid)} />
            <Text style={ui.meta}>Principal and payments include archived commitments.</Text>
          </View>
        </FinancialSummaryCard>
        {!data.rows.length ? <GlassCard style={ui.center}>
          <Text style={ui.heading}>No commitments yet</Text>
          <Text style={ui.body}>Add a bill reminder or track an EMI loan.</Text>
        </GlassCard> : <>
          {data.rows.filter(item => item.needsReview).map(item =>
            <Card key={item.id} item={item} manage={setTask} />)}
          <Deadlines title="Overdue" rows={data.overdue} />
          <Deadlines title="Next 30 days" rows={data.upcoming} />
          <GlassGroup style={s.filters}>{groups.map(label => <GlassChoice key={label} label={label} selected={label === group}
            onPress={() => { setGroup(label); setNotice(''); }} />)}</GlassGroup>
          {!rows?.length && <Text style={ui.body}>No {group.toLowerCase()} commitments.</Text>}
          {rows?.map(item => <Card key={item.id} item={item} manage={setTask} />)}
        </>}
      </>}
    </ScrollView>
    {task && <CommitmentSheet task={task} close={() => setTask(undefined)} saved={message => {
      setGroup(task.kind === 'archive' && task.item.active ? 'Archived' : 'Active');
      setTask(undefined);
      setNotice(message);
      refresh();
      scroll.current?.scrollTo({ y: 0, animated: false });
    }} />}
  </GlassScreen>;
}
const s = StyleSheet.create({
  title: { ...ui.title, fontSize: 26 },
  card: { padding: 18, gap: 12 },
  content: { gap: 12 },
  line: { borderTopWidth: 1, borderTopColor: c.border, paddingTop: 12 },
  late: { color: c.danger },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
});
