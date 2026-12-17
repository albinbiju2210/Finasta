import { PageHeader, pageScrollProps } from '@/components/page-header';
import { useCallback, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Action, ui } from '@/components/account-ui';
import { cashReport, presets, ranges, snapshot, type Filter, type Report, type Snapshot } from '@/components/analytics-model';
import { Accounts, Budgets, Categories, Commitments, dates, Overview, Plans, Savings } from '@/components/analytics-ui';
import { Sheet } from '@/components/budget-sheet';
import { GlassCard, GlassChoice, GlassInput, GlassScreen } from '@/components/glass';
import { localDay } from '@/components/transaction-model';

const sections = { Overview, Categories, Accounts, Budgets, Savings, Commitments, 'Income plans': Plans };
type Section = keyof typeof sections;

function DateSheet({ filter, close, apply }: { filter: Filter; close: () => void; apply: (f: Filter) => void }) {
  const [draft, edit] = useState(filter);
  const [error, warn] = useState(false);
  function save() {
    try { ranges(draft, localDay()); } catch { warn(true); return; }
    apply(draft);
    close();
  }
  return <Sheet title="Date range" close={close} footer={<Action label="Apply dates" onPress={save} />}>
    <View style={ui.row}>
      {presets.map(label => <GlassChoice key={label} label={label} selected={draft.label === label}
        onPress={() => { warn(false); edit({ ...draft, label }); }} />)}
    </View>
    {draft.label === 'Custom range' ? <>
      <Text style={ui.body}>From · YYYY-MM-DD</Text>
      <GlassInput accessibilityLabel="From date" value={draft.from} onChangeText={from => edit({ ...draft, from })} />
      <Text style={ui.body}>Through · YYYY-MM-DD</Text>
      <GlassInput accessibilityLabel="Through date" value={draft.to} onChangeText={to => edit({ ...draft, to })} />
      {error && <Text style={ui.error} accessibilityRole="alert">Enter valid dates in order, starting with the earlier date.</Text>}
    </> : <Text style={ui.meta}>Current periods run through today. Three and six months include the current month. All history covers reportable income and expenses through at least today.</Text>}
  </Sheet>;
}

export default function AnalyticsScreen() {
  const [retry, refresh] = useState(0);
  const [filter, setFilter] = useState<Filter>(() => ({ label: 'This month', from: localDay().slice(0, 8) + '01', to: localDay() }));
  const [section, choose] = useState<Section>('Overview');
  return <Dashboard key={retry} retry={() => refresh(n => n + 1)} filter={filter} setFilter={setFilter}
    section={section} choose={choose} />;
}

function Dashboard({ filter, setFilter, retry, section, choose }: {
  filter: Filter; setFilter: (value: Filter) => void; retry: () => void;
  section: Section; choose: (key: Section) => void;
}) {
  const db = useSQLiteContext();
  const router = useRouter();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [sheet, open] = useState<'section' | 'dates'>();
  const [report, show] = useState<Report>();
  const [data, setData] = useState<Snapshot>();
  const [snapshotFailed, snapshotError] = useState(false);
  const [failed, fail] = useState(false);
  useFocusEffect(useCallback(() => {
    let active = true;
    setData(undefined);
    snapshotError(false);
    snapshot(db).then(value => { if (active) setData(value); }).catch(() => { if (active) snapshotError(true); });
    return () => { active = false; };
  }, [db]));
  useFocusEffect(useCallback(() => {
    let active = true;
    show(undefined);
    fail(false);
    cashReport(db, filter).then(value => { if (active) show(value); }).catch(() => { if (active) fail(true); });
    return () => { active = false; };
  }, [db, filter]));

  const Content = sections[section];
  const dated = section !== 'Budgets' && section !== 'Savings' && section !== 'Commitments';
  const close = () => open(undefined);
  return <GlassScreen>
    <ScrollView {...pageScrollProps} ref={scroll} contentContainerStyle={ui.page}>
      <PageHeader leading={<Text style={ui.title} accessibilityRole="header">Analytics</Text>}>
        <GlassChoice label="‹ Back" selected={false} onPress={() => router.canGoBack() ? router.back() : router.replace('/')} />
      </PageHeader>
      <View style={ui.row}>
        <GlassChoice style={{ flexGrow: 1 }} label={section + '  ▾'} selected={false} onPress={() => open('section')} />
        {dated && <GlassChoice style={{ flexGrow: 1 }} label={filter.label + '  ▾'} selected={false} onPress={() => open('dates')} />}
      </View>
      {failed || snapshotFailed ? <GlassCard>
        <Text accessibilityRole="alert" style={ui.error}>Couldn’t load a complete report. Check the date range and retry.</Text>
        <Action label="Retry" onPress={retry} />
      </GlassCard> : !report || !data ? <ActivityIndicator accessibilityLabel="Loading analytics" /> : <>
        {dated && <View style={ui.group}>
          <Text style={ui.name}>{dates(report.span)}</Text>
          <Text style={ui.meta}>Unclassified entries are included as recorded. Income may include borrowing or returned principal. Lending and card settlements can’t be identified reliably.</Text>
        </View>}
        <Content key={section} report={report} data={data} />
      </>}
    </ScrollView>
    {sheet === 'section' && <Sheet title="Reports" close={close}>
      {(Object.keys(sections) as Section[]).map(key => <GlassChoice key={key} label={key} selected={section === key}
        onPress={() => { choose(key); close(); scroll.current?.scrollTo({ y: 0, animated: false }); }} />)}
    </Sheet>}
    {sheet === 'dates' && <DateSheet filter={filter} close={close} apply={setFilter} />}
  </GlassScreen>;
}
