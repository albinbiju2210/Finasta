import { ChangeHistory } from './change-history';
import { methods } from '../core/journal';
import { useSubmission } from './submission';
import { lockedSpending } from '../core/closed-spending';
import { PageHeader, sheetInsets } from '@/components/page-header';
import { GlassGroup } from '@/components/glass-motion';
import { palette as c, glass } from '@/constants/theme';
import { GlassInput, GlassChoice as Chip } from '@/components/glass';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useRef, useState } from 'react';
import {
  KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Action, money, ui } from './account-ui';
import {
  all, amountInput, localDay, period, removeEntry, saveEntry, validDay, validate,
  type Activity, type Entry, type Filters, type Kind,
} from './transaction-model';

export { Chip };

function Field({ label, value, change, hint, amount, disabled }: {
  label: string; value: string; change: (v: string) => void; hint: string; amount?: boolean; disabled?: boolean;
}) {
  return (
    <View style={ui.group}>
      <Text style={ui.name}>{label}</Text>
      <GlassInput accessibilityLabel={label} style={[s.input, disabled && ui.dim]} value={value}
        onChangeText={change} placeholder={hint} placeholderTextColor={c.muted} editable={!disabled}
        keyboardType={amount ? 'decimal-pad' : 'default'} />
    </View>
  );
}

type Props = {
  data: Activity; entry?: Entry; filters: Filters; filtering: boolean;
  close: () => void; apply: (filters: Filters) => void; saved: (text: string) => void;
};

export function TransactionSheet({ data, entry, filters, filtering, close, apply, saved }: Props) {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<'filters' | 'details' | 'delete' | 'edit'>(filtering ? 'filters' : entry ? 'details' : 'edit');
  const [filter, updateFilter] = useState(filters);
  const [draft, updateDraft] = useState({
    notes:entry?.notes??'', paymentMethod:entry?.payment_method??'',reason:'',
    type: entry?.type ?? ('expense' as Kind), account: entry?.account_id ?? data.preferred ?? '',
    category: entry?.category_id ?? '', amount: entry ? amountInput(entry.amount_paise) : '',
    description: entry?.description ?? '', date: entry?.occurred_at.slice(0, 10) ?? localDay(),
  });
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const submission = useSubmission('entry', () => {}, () => saved('Transaction saved.'));
  const creating = !entry && !filtering;
  function setDraft(next: typeof draft) {
    setError('');
    updateDraft(next);
  }
  function setFilter(next: Filters) {
    setError('');
    updateFilter(next);
  }
  const linked = !!entry?.payment_count;
  const type = filtering ? filter.type : draft.type;
  const accounts = filtering ? data.historical : data.accounts;
  const chosen = data.categories.find(c => c.id === (filtering ? filter.category : draft.category));
  const categories = data.categories.filter(c => (!type || type === c.type) &&
    c.name.toLowerCase().includes(query.trim().toLowerCase()));
  const title = mode === 'filters' ? 'Filters' : mode === 'details' ? 'Transaction details' :
    mode === 'delete' ? 'Reverse transaction?' : entry ? 'Edit transaction' : 'New transaction';

  function dismiss() {
    if (lock.current || (creating && submission.busy)) return;
    if (creating && submission.review) { saved('Check your submission in Add.'); return; }
    if (mode === 'delete') { setError(''); setMode('details'); }
    else close();
  }

  function applyFilters() {
    if ((filter.start || filter.end) && (!validDay(filter.start) || !validDay(filter.end) || filter.start > filter.end)) {
      return setError('Enter two valid dates, with the start on or before the end.');
    }
    apply(filter);
  }

  async function submit() {
    if (lock.current) return;
    const input = mode === 'delete' && entry ? null : validate(draft, data, entry);
    if (typeof input === 'string') return setError(input);
    if(input && draft.paymentMethod && draft.paymentMethod!==entry?.payment_method &&
      (draft.paymentMethod==='Credit card')!==(data.accounts.find(a=>a.id===draft.account)?.type==='credit'))
      return setError('Choose Credit card only for credit accounts.');
    if (creating && input) return submission.submit({kind:'entry',input});
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      if (input) await saveEntry(db, input, entry);
      else if (entry) await removeEntry(db, entry,entry.revision);
      saved(!input ? 'Transaction reversed.' : entry ? 'Transaction updated.' : 'Transaction saved.');
    } catch (cause) {
      console.error(cause);
      setError(cause instanceof Error && (cause.message===lockedSpending||/^(Unlink|Entry changed|This historical)/.test(cause.message)) ? cause.message : 'Couldn’t save this change. Close and reopen the transaction to check its current state.');
      lock.current = false;
      setBusy(false);
    }
  }

  function selectCategory(id: string | null) {
    if (filtering) setFilter({ ...filter, category: id });
    else setDraft({ ...draft, category: id ?? '' });
    setQuery('');
  }

  const selection = (
    <>
      <Text style={ui.name}>Account</Text>
      <View style={ui.row}>
        {filtering && <Chip label="Any account" selected={!filter.account} onPress={() => setFilter({ ...filter, account: '' })} />}
        {entry?.archived_at && <Chip label={entry.account_name + ' · archived'} selected={draft.account === entry.account_id}
          onPress={() => setDraft({ ...draft, account: entry.account_id })} />}
        {accounts.map(a => <Chip key={a.id} label={a.name} selected={a.id === (filtering ? filter.account : draft.account)}
          onPress={() => filtering ? setFilter({ ...filter, account: a.id }) : setDraft({ ...draft, account: a.id })} />)}
      </View>
      <Field label="Category" value={query} change={setQuery} hint="Find a category" />
      {!!query && chosen && <Text style={ui.meta}>Selected · {chosen.name}</Text>}
      <View style={ui.row}>
        {filtering && <>
          <Chip label="Any category" selected={filter.category === ''} onPress={() => selectCategory('')} />
          {data.entries.some(t => !t.category_id) &&
            <Chip label="Uncategorised" selected={filter.category === null} onPress={() => selectCategory(null)} />}
        </>}
        {categories.map(c => <Chip key={c.id} label={c.name}
          selected={c.id === (filtering ? filter.category : draft.category)} onPress={() => selectCategory(c.id)} />)}
        {!categories.length && <Text style={ui.body}>No matching categories.</Text>}
      </View>
    </>
  );

  return (
    <Modal transparent animationType="fade" onRequestClose={dismiss}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[s.overlay, sheetInsets(insets)]}>
        <Pressable accessible={false} onPress={dismiss} style={StyleSheet.absoluteFill} />
        <View style={s.sheet} accessibilityViewIsModal>
          <PageHeader style={s.header} leading={<Text accessibilityRole="header" style={ui.heading}>{title}</Text>}>
            <Action light label={mode === 'details' ? 'Close' : 'Cancel'} disabled={busy} onPress={dismiss} />
          </PageHeader>
          <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled" pointerEvents={busy ? 'none' : 'auto'}>
            {creating && submission.review ? submission.review : mode === 'filters' ? <>
              <Text style={ui.name}>Reporting period</Text>
              <GlassGroup style={ui.row}>
                {(['This month', 'Last month', 'All dates'] as const).map(label => {
                  const range = label === 'All dates' ? { start: '', end: '' } : period(label === 'Last month');
                  return <Chip key={label} label={label} selected={filter.start === range.start && filter.end === range.end}
                    onPress={() => setFilter({ ...filter, ...range })} />;
                })}
              </GlassGroup>
              <Field label="From" hint="YYYY-MM-DD" value={filter.start} change={start => setFilter({ ...filter, start })} />
              <Field label="Through" hint="YYYY-MM-DD" value={filter.end} change={end => setFilter({ ...filter, end })} />
              {selection}
            </> : mode === 'edit' ? <>
              <GlassGroup style={ui.row}>
                {(['expense', 'income'] as const).map(kind => (
                  <Chip key={kind} label={kind === 'expense' ? 'Expense' : 'Income'} selected={type === kind}
                    disabled={linked} onPress={() => {
                      if (type !== kind) { setQuery(''); setDraft({ ...draft, type: kind, category: '' }); }
                    }} />
                ))}
              </GlassGroup>
              {linked && <Text style={ui.body}>The linked payment controls the amount and type.</Text>}
              <Field label="Amount (₹)" hint="0.00" amount disabled={linked} value={draft.amount}
                change={amount => setDraft({ ...draft, amount })} />
              <Field label="Description" hint="Defaults to the category name" value={draft.description}
                change={description => setDraft({ ...draft, description })} />
              <Text style={ui.name}>Payment method</Text>
              <View style={ui.row}>{methods.map(method=><Chip key={method} label={method}
                selected={draft.paymentMethod===method} onPress={()=>setDraft({...draft,paymentMethod:draft.paymentMethod===method?'':method})}/>)}</View>
              <Field label="Notes" value={draft.notes} change={notes=>setDraft({...draft,notes})} hint="Optional reference"/>
              {!!entry&&<Field label="Reason for correction" value={draft.reason} change={reason=>setDraft({...draft,reason})} hint="Optional"/>}
              <Field label="Date" hint="YYYY-MM-DD" value={draft.date} change={date => setDraft({ ...draft, date })} />
              {!data.accounts.length && !entry?.archived_at ? <>
                <Text style={ui.body}>Create or unarchive an account before recording a transaction.</Text>
                <Action label="Open accounts" onPress={() => { close(); router.navigate('/accounts'); }} />
              </> : selection}
              {data.accounts.some(a => a.id === draft.account && a.type === 'credit') && type === 'income' &&
                <Text style={ui.body}>Credit account income records are excluded from reported income.</Text>}
              <Text style={ui.meta}>Card purchases count as spending. Do not enter a card payment as another expense. Pay or refund a card in Accounts. Use this form for income and purchases. Record transfers and commitment payments in their own screens. Use Debts & Receivables for personal borrowing and lending.</Text>
            </> : entry && <>
              <Text style={ui.title}>{money(entry.amount_paise)}</Text>
              <Text style={ui.heading}>{entry.description}</Text>
              <Text style={ui.body}>{entry.card_kind ?? entry.personal_label ?? (entry.type === 'income' ? 'Income' : 'Expense')} · {entry.category_name ?? 'Uncategorised'}</Text>
              <Text style={ui.body}>{entry.account_name}{entry.archived_at ? ' · archived' : ''} · {entry.occurred_at.slice(0, 10)}</Text>
              {!!entry.payment_method&&<Text style={ui.body}>{entry.payment_method}</Text>}
              {!!entry.notes&&<Text style={ui.body}>{entry.notes}</Text>}
              {entry.card_kind ? <>
                <Text style={ui.body}>Card {entry.card_kind} · Spending impact {money(entry.reported_paise)}</Text>
                <Action label="View card history" light onPress={() => {
                  dismiss();
                  router.push({pathname:'/accounts/[id]',params:{id:entry.account_id}});
                }} />
              </> : entry.personal_label ? <>
                <Text style={ui.body}>Principal {money(entry.principal!)} · Interest {money(entry.interest!)}</Text>
                <Text style={ui.meta}>Reported {entry.interest_type} · {money(entry.reported_paise)}</Text>
                <Action light label="View agreement" onPress={() => {
                  dismiss();
                  router.push({ pathname: '/debts', params: { id: entry.agreement_id! } });
                }} />
              </> : <>
              {linked && <Text style={ui.success}>Linked commitment payment · {entry.commitment_name}</Text>}
              {entry.payment_count > 1 ? <Text style={ui.error}>Multiple payment links. Totals unavailable.</Text> :
                entry.reported_paise !== entry.amount_paise && <Text style={ui.body}>{entry.type === 'income'
                  ? 'Credit account entries are excluded from income.'
                  : 'Only allocated interest counts as expense · ' + money(entry.reported_paise)}</Text>}
              {!linked&&mode==='details'&&<ChangeHistory entry={entry.id}/>}
              {linked&&<Text style={ui.meta}>Review payments in Commitments.</Text>}
              {mode === 'delete' ? <Text style={ui.error}>Remove this movement from balances and reports? Its original details stay in change history.</Text> :
                <View style={ui.row}>
                  {!linked&&<Action label="Edit" onPress={() => setMode('edit')} />}
                  {!linked && <Action destructive label="Reverse" onPress={() => setMode('delete')} />}
                </View>}
              </>}
            </>}
          </ScrollView>
          {mode !== 'details' && <View style={s.footer}>
            {!!error && <Text accessibilityRole="alert" style={ui.error}>{error}</Text>}
            {creating && !!submission.error && <Text accessibilityRole="alert" style={ui.error}>{submission.error}</Text>}
            {creating && submission.review ? null : filtering ? <View style={[ui.row, ui.between]}>
              <Action light label="Reset all" onPress={() => apply(all)} />
              <Action label="Apply filters" onPress={applyFilters} />
            </View> : <Action destructive={mode === 'delete'} disabled={busy || (creating && submission.busy)} label={busy ? 'Saving…' : mode === 'delete' ? 'Confirm reversal' :
              entry ? 'Update transaction' : 'Save transaction'} onPress={submit} />}
          </View>}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12, backgroundColor: c.scrim },
  sheet: { maxHeight: '100%', width: '100%', maxWidth: 540, ...glass.sheet, overflow: 'hidden' },
  header: { paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderColor: c.border },
  body: { padding: 18, gap: 14 },
  footer: { padding: 14, gap: 10, borderTopWidth: 1, borderColor: c.border },
  input: { ...glass.input },
});
