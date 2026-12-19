import { ChangeHistory } from '@/components/change-history';
import { Sheet } from '@/components/budget-sheet';
import { PageHeader, pageScrollProps } from '@/components/page-header';
import { Lens } from '@/components/liquid';
import { palette as c } from '@/constants/theme';
import { GlassScreen, GlassInput, FinancialSummaryCard } from '@/components/glass';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { SymbolView } from 'expo-symbols';
import { memo, useCallback, useDeferredValue, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, SectionList, StyleSheet, Text, View } from 'react-native';
import { Action, money, ui, useAccountRead } from '@/components/account-ui';
import { activityView, all, loadActivity, period, validDay, type Entry, type Filters } from '@/components/transaction-model';
import { Chip, TransactionSheet } from '@/components/transaction-sheet';
import { icons } from '@/components/category-icons';

function dateTitle(day: string) {
  if (!validDay(day)) return day || 'Undated';
  return new Date(day + 'T12:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

const Row = memo(function Row({ item, open }: { item: Entry; open: (entry: Entry) => void }) {
  const income = item.type === 'income';
  const icon = icons[item.category_id as keyof typeof icons] ?? (income ? 'south_west' : 'north_east');
  return (
    <Pressable accessibilityRole="button" onPress={() => open(item)} style={({ pressed }) => [ui.card, s.row, pressed && ui.dim]}><Lens layer="row" />
      <View style={[ui.icon, income ? s.inflow : s.outflow]}>
        <SymbolView name={{ android: icon, web: icon, ios: income ? 'arrow.down.left' : 'arrow.up.right' }}
          tintColor={income ? c.success : c.danger} size={21} />
      </View>
      <View style={[ui.flex, ui.group]}>
        <Text style={ui.name} numberOfLines={2}>{item.description}</Text>
        <Text style={ui.meta}>{item.category_name ?? 'Uncategorised'} · {item.account_name}</Text>
        {!!item.personal_label && <Text style={ui.meta}>Principal {money(item.principal!)} · Interest {money(item.interest!)}</Text>}
        {!!item.payment_count && <Text style={ui.meta}>Linked payment</Text>}
      </View>
      <View style={s.amount}>
        <Text style={[ui.name, income ? s.positive : s.negative]}>{income ? '+' : '−'}{money(item.amount_paise)}</Text>
        <Text style={ui.meta}>{item.card_kind ? 'Card · '+item.card_kind : item.personal_label ? 'Personal' : income ? 'Income' : 'Expense'}</Text>
        {item.amount_paise !== item.reported_paise && item.payment_count <= 1 &&
          <Text style={ui.meta}>Reported {money(item.reported_paise)}</Text>}
      </View>
    </Pressable>
  );
});

export default function TransactionsScreen() {
  const db = useSQLiteContext();
  const { data, failed, refresh } = useAccountRead(useCallback(() => loadActivity(db), [db]));
  const [history,show]=useState(false);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<Filters>(all);
  const [sheet, setSheet] = useState<Entry | 'add' | 'filters'>();
  const [message, setMessage] = useState('');
  const list = useRef<SectionList<Entry>>(null);
  const appliedSearch = useDeferredValue(search);
  const pendingSearch = search !== appliedSearch;
  const open = useCallback((entry: Entry) => {
    if (!pendingSearch) setSheet(entry);
  }, [pendingSearch]);
  const renderRow = useCallback(({ item }: { item: Entry }) => <Row item={item} open={open} />, [open]);
  const view = useMemo(() => activityView(data?.entries ?? [], filters, appliedSearch), [data, filters, appliedSearch]);
  useFocusEffect(useCallback(() => { setMessage(''); }, []));
  const reset = () => { setFilters(all); setSearch(''); setMessage(''); };
  const filtered = !!(search || filters.account || filters.start || filters.category !== '' || filters.type);
  const range = !filters.start ? 'All dates' :
    filters.start === period().start && filters.end === period().end ? 'Month to date' :
    dateTitle(filters.start) + ' – ' + dateTitle(filters.end);
  const selected = [
    data?.historical.find(a => a.id === filters.account)?.name,
    filters.category === null ? 'Uncategorised' : data?.categories.find(c => c.id === filters.category)?.name,
  ].filter(Boolean).join(' · ');

  if (failed || !data) return (
    <GlassScreen style={[ui.screen, ui.center]}>
      {failed ? <>
        <Text accessibilityRole="alert" style={ui.body}>Couldn’t load transactions.</Text>
        <Action label="Retry" onPress={refresh} />
      </> : <ActivityIndicator color={c.primary} accessibilityLabel="Loading transactions" />}
    </GlassScreen>
  );

  return (
    <GlassScreen cacheGlass tab edges={['top', 'left', 'right']}>
      <SectionList {...pageScrollProps} ref={list} sections={view.sections} windowSize={7} maxToRenderPerBatch={6} stickySectionHeadersEnabled={false}
        keyExtractor={item => item.id} keyboardShouldPersistTaps="handled"
        contentContainerStyle={[ui.page, s.list]}
        ListHeaderComponent={<View style={s.header}>
          <PageHeader leading={<Text accessibilityRole="header" style={ui.title}>Transactions</Text>}>
            <Action label="+ Add" onPress={() => setSheet('add')} />
          </PageHeader>
          <Text style={ui.body}>Review income and spending across your accounts.</Text>
          <FinancialSummaryCard>
            <View style={[ui.row, ui.between]}>
              <Text style={[ui.body, ui.white]}>Net cash flow</Text>
              <Pressable accessibilityRole="button" onPress={() => setSheet('filters')} style={[ui.badge, s.period]}>
                <Text style={[ui.meta, ui.white]}>{range}  ⌄</Text>
              </Pressable>
            </View>
            {view.totals ? <>
              <Text numberOfLines={1} adjustsFontSizeToFit style={ui.total}>{money(view.totals.net)}</Text>
              <View style={[ui.row, s.rule]}>
                <View style={s.metric}>
                  <Text style={[ui.meta, ui.white]}>↙  Income</Text>
                  <Text style={[ui.heading, s.positive]}>{money(view.totals.income)}</Text>
                </View>
                <View style={s.metric}>
                  <Text style={[ui.meta, ui.white]}>↗  Expenses</Text>
                  <Text style={[ui.heading, s.negative]}>{money(view.totals.expenses)}</Text>
                </View>
              </View>
            </> : <Text accessibilityRole="alert" style={ui.white}>Totals unavailable. Check for duplicate payment links or unsupported amounts.</Text>}
          </FinancialSummaryCard>
          {!!message && <Text accessibilityLiveRegion="polite" style={ui.success}>{message}</Text>}
          <View style={ui.row}>
            <View style={s.search}>
              <SymbolView name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }} size={20} tintColor={c.textSecondary} />
              <GlassInput accessibilityLabel="Search transactions" value={search} onChangeText={setSearch}
                style={[ui.flex, s.input]} placeholder="Search notes or description" placeholderTextColor={c.textSecondary} />
            </View>
            <Action label="Filters" onPress={() => setSheet('filters')} />
          </View>
          <View style={ui.row}>
            {(['', 'income', 'expense'] as const).map(type => (
              <Chip key={type} label={type === '' ? 'All' : type === 'income' ? 'Income' : 'Expense'}
                selected={filters.type === type} onPress={() => {
                  const category = data.categories.find(c => c.id === filters.category);
                  setFilters({ ...filters, type, category: type && category && category.type !== type ? '' : filters.category });
                }} />
            ))}
          </View>
          {!!selected && <Text style={ui.body}>{selected}</Text>}
          <PageHeader leading={<Text accessibilityRole="header" style={ui.heading}>{search===appliedSearch?'History · '+view.count:'Filtering…'}</Text>}>
          <Action light label="Change history" onPress={()=>show(true)}/>
            {filtered && <Action light label="Reset all" onPress={reset} />}
          </PageHeader>
        </View>}
        renderSectionHeader={({ section }) => <Text style={s.day}>{dateTitle(section.title)}</Text>}
        renderItem={renderRow}
        ListEmptyComponent={<View style={[ui.card, ui.center]}><Lens layer="row" />
          <Text style={ui.heading}>{filtered ? 'No matching transactions' : 'No transactions yet'}</Text>
          <Text style={ui.body}>{filtered ? 'Change your search or reset the filters.' : 'Use + Add to record income or spending.'}</Text>
        </View>}
      />
      {history&&<Sheet title="Transaction changes" busy={false} close={()=>show(false)}><ChangeHistory/></Sheet>}
      {sheet && <TransactionSheet data={data} entry={typeof sheet === 'object' ? sheet : undefined}
        filters={filters} filtering={sheet === 'filters'} close={() => setSheet(undefined)}
        apply={next => { if (next === all) reset(); else setFilters(next); setSheet(undefined); }}
        saved={text => {
          setSheet(undefined);
          setMessage(text + (filtered ? ' Filters remain active.' : ''));
          refresh();
          list.current?.getScrollResponder()?.scrollTo({ y: 0, animated: false });
        }} />}
    </GlassScreen>
  );
}

const s = StyleSheet.create({
  list: { gap: 0 },
  header: { gap: 12, paddingBottom: 8 },
  period: { minHeight: 46, justifyContent: 'center' },
  rule: { borderTopWidth: 1, borderColor: c.rim, paddingTop: 16 },
  metric: { flexGrow: 1, flexBasis: 116, gap: 5 },
  search: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: c.input, borderRadius: 26, paddingHorizontal: 14 },
  input: { paddingHorizontal: 6, backgroundColor: c.input, borderColor: c.input, fontSize: 16, minHeight: 50, color: c.text },
  day: { color: c.textSecondary, fontSize: 13, fontWeight: '600', marginTop: 12, marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', padding: 14, gap: 10, marginBottom: 9 },
  amount: { maxWidth: '44%', alignItems: 'flex-end', gap: 4 },
  inflow: { backgroundColor: c.successMuted },
  outflow: { backgroundColor: c.dangerMuted },
  negative: { color: c.danger },
  positive: { color: c.success },
});
