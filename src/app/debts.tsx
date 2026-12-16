import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, BackHandler, ScrollView, Text, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Action, money, ui, useAccountRead } from '@/components/account-ui';
import { FinancialSummaryCard, GlassCard, GlassChoice, GlassInput, GlassScreen } from '@/components/glass';
import { DebtSheet, type Edit } from '@/components/debt-sheet';
import { history, overview, state, gross, type Agreement, type Movement, type Side } from '@/core/personal';
import { acknowledge, pending, resume } from '@/core/pending';
import { personalEnabled } from '@/core/report-source';
import { glass, palette as c } from '@/constants/theme';

const labels = { owe: 'Money I owe', lent: 'Owed to me' };
const filters = ['Active','Overdue','Partial','Settled','Archived','Voided'] as const;

function MovementRow({ item, inspect, correct }: {
  item: Movement; inspect?: () => void; correct?: (e: Edit) => void;
}) {
  return <View style={[ui.group, { paddingVertical: 8 }]}>
    <View style={[ui.row,ui.between]}>
      <Text style={[ui.name,{flexShrink:1}]}>{item.label}</Text>
      <Text style={ui.name}>{money(gross(item.principal,item.interest))}</Text>
    </View>
    <Text style={ui.body}>{item.day} · {item.account}</Text>
    <Text style={ui.meta}>Principal {money(item.principal)} · Interest {money(item.interest)}</Text>
    {!!item.notes && <Text style={ui.meta}>{item.notes}</Text>}
    {!!item.reason && <Text style={ui.meta}>Original {item.original_day} · {item.reason}</Text>}
    {!!item.reversed && <Text style={ui.error}>Reversed</Text>}
    {inspect && <Action light label={item.name + '  ›'} onPress={inspect} />}
    {correct && !item.reversed && item.role !== 'reversal' && <View style={ui.row}>
      <GlassChoice label="Correct" selected={false} onPress={() => correct({ action: 'replace',original:item })} />
      <GlassChoice label="Reverse" selected={false} onPress={() => correct({ action: 'reverse',original:item })} />
    </View>}
  </View>;
}

function HistoryPage({ agreement, offset, move, edit }: {
  agreement: Agreement; offset: number; move: (n: number) => void; edit: (e: Edit) => void;
}) {
  const db = useSQLiteContext();
  const read = useAccountRead(useCallback(() => history(db,agreement.id,offset), [db,agreement.id,offset]));
  return <GlassCard>
    <Text style={ui.heading}>History · {agreement.postings}</Text>
    {read.failed ? <Action light label="History unavailable · Retry" onPress={read.refresh} /> :
      !read.data ? <ActivityIndicator /> : read.data.map(item =>
        <MovementRow key={item.id} item={item} correct={agreement.archived || !agreement.original ? undefined : edit} />)}
    {agreement.postings > 10 && <View style={ui.row}>
      <GlassChoice label="Newer" selected={false} disabled={!offset} onPress={() => move(offset-10)} />
      <GlassChoice label="Older" selected={false} disabled={offset+10 >= agreement.postings} onPress={() => move(offset+10)} />
    </View>}
  </GlassCard>;
}

export default function Debts() {
  const db = useSQLiteContext();
  const params = useLocalSearchParams<{id?: string}>();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [side, switchTo] = useState<Side>('owe');
  const [id, select] = useState<string | undefined>(params.id);
  const [edit, open] = useState<Edit>();
  const [working, setWorking] = useState(false);
  const guard = useRef(false);
  const [problem, setProblem] = useState('');
  const [message, notify] = useState('');
  const [filter, choose] = useState<typeof filters[number]>('Active');
  const [search, find] = useState('');
  const [offset, move] = useState(0);
  const [page, show] = useState(0);
  const enabled = personalEnabled(db);
  const { data, failed, refresh } = useAccountRead(useCallback(async () => enabled ? { ...await overview(db), receipt: await pending(db) } : null, [db,enabled]));
  const agreement = data && [...data.owe.list,...data.lent.list].find(a => a.id === id);
  const selected = agreement?.side ?? side;
  const summary = data?.[selected];
  const rows = summary?.list.filter(a => {
    const label = state(a);
    return (filter === 'Active' ? a.outstanding > 0 : filter === 'Partial' ? a.outstanding > 0 && a.outstanding < a.original : label === filter)
      && (a.name+' '+a.notes+' '+a.party_id).toLowerCase().includes(search.trim().toLowerCase());
  }) ?? [];
  const inspect = useCallback((next?: string) => {
    switchTo(selected);
    select(next);
    notify('');
    setProblem('');
    move(0);
    scroll.current?.scrollTo({ y: 0, animated: false });
  }, [selected]);
  const back = () => id ? inspect() : router.canGoBack() ? router.back() : router.replace('/explore');
  const receipt = data?.receipt;
  useFocusEffect(useCallback(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (edit || guard.current) return true;
      if (!id || receipt) return false;
      inspect();
      return true;
    });
    return () => listener.remove();
  }, [edit, id, receipt, inspect]));
  useEffect(() => {
    if (receipt) scroll.current?.scrollTo({ y: 0, animated: false });
  }, [receipt]);

  async function resolve(retry: boolean) {
    if (!receipt || guard.current) return;
    setProblem('');
    guard.current=true;
    setWorking(true);
    try {
      if (retry) {
        await resume(db, receipt.id);
        notify('Confirmed. Review the saved result.');
      } else {
        await acknowledge(db, receipt.id, !!receipt.committed);
        inspect(receipt.committed ? receipt.identity.agreement_id : undefined);
      }
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Check the saved request before continuing.');
    } finally {
      guard.current=false;
      setWorking(false);
      refresh();
    }
  }
  return <GlassScreen>
    <ScrollView ref={scroll} contentContainerStyle={ui.page} keyboardShouldPersistTaps="handled">
      <View style={[ui.row,ui.between]}>
        <Text accessibilityRole="header" style={[ui.title,ui.flex]}>{id ? 'Agreement' : 'Debts & Receivables'}</Text>
        <GlassChoice label="‹ Back" selected={false} disabled={working} onPress={receipt ? () => router.canGoBack() ? router.back() : router.replace('/explore') : back} />
      </View>
      {!!problem && !receipt?.issue && <Text accessibilityRole="alert" style={ui.error}>{problem}</Text>}
      {!!message && <Text accessibilityLiveRegion="polite" style={ui.success}>{message}</Text>}
      {!enabled ? <GlassCard>
        <Text style={ui.heading}>Database upgrade required</Text>
        <Text style={ui.body}>Personal agreements are available in the separate preview. This database remains on version 6.</Text>
      </GlassCard> : failed ? <GlassCard>
        <Text style={ui.error}>Couldn’t load the personal ledger.</Text>
        <Action label="Retry" onPress={refresh} />
      </GlassCard> : !data || !summary ? <ActivityIndicator accessibilityLabel="Loading agreements" /> :
        receipt ? <GlassCard>
          <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={ui.heading}>
            {receipt.committed ? 'Saved successfully' : 'Not posted · Review before retrying'}
          </Text>
          <Text style={ui.name}>{receipt.person} · {receipt.side==='owe' ? 'Money I owe' : 'Owed to me'}</Text>
          <Text style={ui.body}>{receipt.actionLabel} · {receipt.command.date}</Text>
          {receipt.old_account && <Text style={ui.body}>Undo · {receipt.old_account} · Principal {money(receipt.old_principal)} · Interest {money(receipt.old_interest)}</Text>}
          {receipt.account && <Text style={ui.body}>{receipt.account} · Principal {money(receipt.identity.principal)} · Interest {money(receipt.identity.interest)}</Text>}
          {!!receipt.identity.reason && <Text style={ui.body}>{receipt.identity.reason}</Text>}
          {!!receipt.identity.due && <Text style={ui.body}>Due {receipt.identity.due}</Text>}
          {!!receipt.identity.notes && <Text style={ui.body}>{receipt.identity.notes}</Text>}
          {receipt.committed ? <>
            <Text style={ui.meta}>Already recorded · Reference {(receipt.operation ?? receipt.id).slice(-16)}</Text>
            <Action label="View agreement" disabled={working} onPress={() => resolve(false)} />
          </> : <>
            {!!receipt.issue && <Text accessibilityRole="alert" style={ui.error}>{receipt.issue}</Text>}
            <Text style={ui.meta}>Retry uses the saved request. If the details or correction day changed, discard this draft and review a new entry.</Text>
            <Action label="Retry saved request" disabled={working || !!receipt.issue} onPress={() => resolve(true)} />
            <Action light label="Discard unposted draft" disabled={working} onPress={() => resolve(false)} />
          </>}
        </GlassCard> : id && !agreement ? <Action light label="Refresh agreement" onPress={refresh} /> : agreement ? <>
          <FinancialSummaryCard>
            <Text style={ui.meta}>{labels[selected]} · {state(agreement)}</Text>
            <Text style={ui.heading}>{agreement.name}</Text>
            <Text style={ui.meta}>Outstanding principal</Text>
            <Text style={[ui.total,agreement.outstanding>99999999 && { fontSize:20 }]}>{money(agreement.outstanding)}</Text>
            <Text style={ui.body}>Original {money(agreement.first_amount)} · {agreement.first_day}</Text>
            {agreement.corrected_day && !!agreement.original && <Text style={ui.body}>
              Corrected principal {money(agreement.original)} · {agreement.corrected_day}
            </Text>}
            {!!agreement.original && <>
              <View style={glass.track}>
                <View style={{ height:8, backgroundColor:c.success,
                  width:`${(1-agreement.outstanding/agreement.original)*100}%` }} />
              </View>
            </>}
            <Text style={ui.body}>Interest {selected === 'owe' ? 'paid' : 'received'} · {money(agreement.interest_total)}</Text>
            <Text style={ui.meta}>{agreement.due ? 'Due '+agreement.due : 'No due date'} · Manual interest</Text>
            {!!agreement.notes && <Text style={ui.body}>{agreement.notes}</Text>}
            {!!agreement.outstanding && <Action label={selected === 'owe' ? 'Record repayment' : 'Record collection'}
              onPress={() => open({ action:'pay' })} />}
            {!!agreement.original && <View style={ui.row}>
              {!agreement.archived && <GlassChoice label="Edit details" selected={false} onPress={() => open({action:'edit'})} />}
              {!agreement.outstanding && <GlassChoice label={agreement.archived ? 'Restore' : 'Archive'} selected={false}
                onPress={() => open({action:agreement.archived ? 'restore' : 'archive'})} />}
            </View>}
          </FinancialSummaryCard>
          <GlassCard>
            <Text style={ui.name}>{agreement.name} · {agreement.party_id.slice(-4)}</Text>
            <Text style={ui.body}>Across agreements · {labels[selected]} {money(summary.people.get(agreement.party_id) ?? 0)}</Text>
            <Action light label="Active records on this side" onPress={() => {
              find(agreement.party_id); choose('Active'); show(0); inspect();
            }} />
          </GlassCard>
          <HistoryPage key={agreement.id+'-'+agreement.version+'-'+offset} agreement={agreement} offset={offset} move={move} edit={open} />
        </> : <>
          <View style={ui.row}>{(['owe','lent'] as const).map(k => <GlassChoice key={k} style={{ flexGrow:1 }}
            label={labels[k]} selected={side===k} onPress={() => { switchTo(k); choose('Active'); show(0); find(''); notify(''); }} />)}</View>
          <FinancialSummaryCard>
            <Text style={ui.body}>{labels[side]} · Outstanding</Text>
            <Text style={[ui.total,summary.total>99999999 && {fontSize:20}]}>{money(summary.total)}</Text>
            <Text style={summary.overdue ? ui.error : ui.meta}>Overdue · {money(summary.overdue)}</Text>
            <Text style={ui.body}>{labels[side==='owe'?'lent':'owe']} · {money(side==='owe'?data.lent.total:data.owe.total)}</Text>
            <Action label={side==='owe'?'+ Add borrowing':'+ Add lending'} onPress={() => open({action:'open'})} />
          </FinancialSummaryCard>
          {summary.upcoming.length>0 && <GlassCard>
            <Text style={ui.heading}>Due within 30 days · {summary.upcoming.length}</Text>
            {summary.upcoming.slice(0,3).map(a => <Action light key={a.id} onPress={() => inspect(a.id)}
              label={a.name+' · '+(a.due===data.today?'Today':a.due)+' · '+money(a.outstanding)} />)}
          </GlassCard>}
          <GlassInput accessibilityLabel="Search agreements" value={search} placeholder="Search people or notes"
            onChangeText={value => { find(value); show(0); }} />
          <View style={ui.row}>{filters.map(f => <GlassChoice key={f} selected={filter===f} label={f}
            onPress={() => { choose(f); show(0); }} />)}</View>
          {!rows.length && <GlassCard>
            <Text style={ui.heading}>{summary.list.length ? 'No matching agreements' : 'No agreements yet'}</Text>
            <Text style={ui.body}>{summary.list.length ? 'Try another filter or search.' :
              'Record a new exchange with a person. Formal loans and EMIs stay in Commitments.'}</Text>
          </GlassCard>}
          {rows.slice(page,page+8).map(a => <GlassCard key={a.id}>
            <View style={[ui.row, ui.between]}>
              <Text style={[ui.heading,{flexShrink:1}]}>{a.name}</Text>
              <Text style={state(a)==='Overdue'?ui.error:ui.meta}>{state(a)}</Text>
            </View>
            <Text style={ui.name}>{money(a.outstanding)} outstanding</Text>
            <Text style={ui.meta}>{a.opened} · {a.due?'Due '+a.due:'Unscheduled'}</Text>
            <Text style={ui.meta}>Person total · {money(summary.people.get(a.party_id) ?? 0)}</Text>
            <Action light label="View agreement" onPress={() => inspect(a.id)} />
          </GlassCard>)}
          {rows.length>8 && <View style={ui.row}>
            <GlassChoice label="Previous" disabled={!page} selected={false} onPress={() => show(page-8)} />
            <GlassChoice label="Next" disabled={page+8>=rows.length} selected={false} onPress={() => show(page+8)} />
          </View>}
          {!!data.recent.length && <GlassCard>
            <Text style={ui.heading}>Recent activity · Both sides</Text>
            {data.recent.map(item => <MovementRow key={item.id} item={item} inspect={() => inspect(item.agreement_id)} />)}
          </GlassCard>}
        </>}
    </ScrollView>
    {edit && data && <DebtSheet data={data} agreement={agreement || undefined} side={selected} edit={edit} close={() => open(undefined)}
      done={(key,text,error) => { open(undefined); inspect(key || undefined); if (error) setProblem(text); else notify(text); refresh(); }} />}
  </GlassScreen>;
}
