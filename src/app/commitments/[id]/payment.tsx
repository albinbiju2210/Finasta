import { PageHeader, pageScrollProps } from '@/components/page-header';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { Action, money, ui, useAccountRead } from '@/components/account-ui';
import { paymentOptions, reviewPayment } from '@/components/commitment-model';
import { Field, Loading, Pair, useSubmission } from '@/components/commitment-ui';
import { FinancialSummaryCard, GlassCard, GlassChoice, GlassScreen } from '@/components/glass';
import { Sheet } from '@/components/budget-sheet';
import { amountInput, localDay } from '@/components/transaction-model';

type Review = ReturnType<typeof reviewPayment>;
type Receipt = Awaited<ReturnType<Review['save']>>;

export default function PaymentScreen() {
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();
  const db = useSQLiteContext();
  const { data, failed, refresh } = useAccountRead(useCallback(() => paymentOptions(db, id), [db, id]));
  const { submit, busy, error, clear, locked } = useSubmission();
  const [account, setAccount] = useState('');
  const [category, setCategory] = useState('');
  const [amount, setAmount] = useState<string>();
  const [date, setDate] = useState(() => localDay());
  const [override, setOverride] = useState('');
  const [notes, setNotes] = useState('');
  const [review, setReview] = useState<Review>();
  const [receipt, setReceipt] = useState<Receipt & { total: number }>();
  const item = data?.detail.item;
  const next = data?.detail.next;
  const selectedAccount = data?.accounts.find(a => a.id === account) ?? (!account ? data?.accounts[0] : undefined);
  const selectedCategory = data?.categories.find(c => c.id === category) ?? (!category ?
    data?.categories.find(c => c.name.toLowerCase() === 'bills') ?? data?.categories[0] : undefined);
  const currentAmount = amount ?? (next ? amountInput(next.remaining) : '');
  const back = () => router.canGoBack() ? router.back() : router.replace('/commitments');

  function check() {
    if (!data) return;
    void submit(async () => setReview(reviewPayment(data.detail, {
      accountId: selectedAccount?.id ?? '', categoryId: selectedCategory?.id ?? '',
      amount: currentAmount, date: date.trim(), override: override.trim(), notes: notes.trim(),
    })));
  }

  function confirm() {
    if (!review || receipt) return;
    void submit(async () => {
      const result = await review.save(db);
      setReceipt({ ...result, total: review.request.paymentAmountPaise });
      setReview(undefined);
      refresh();
    });
  }

  return <GlassScreen>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView {...pageScrollProps} key={receipt ? 'receipt' : 'form'} contentContainerStyle={ui.page} keyboardShouldPersistTaps="handled">
        <PageHeader leading={<Action label="‹ Back" light onPress={back} disabled={busy} />} />
        {receipt ? <>
          <Text accessibilityLiveRegion="polite" style={ui.success}>Payment recorded.</Text>
          <FinancialSummaryCard>
            <Text style={ui.heading}>{item?.name}</Text>
            <Text style={ui.body}>Installment {receipt.installmentNumber} · {date}</Text>
            <Pair label="Payment" value={money(receipt.total)} />
            <Pair label="Principal" value={money(receipt.principalPaidPaise)} />
            <Pair label="Interest" value={money(receipt.interestPaidPaise)} />
            <Pair label="Unapplied" value={money(receipt.unappliedPaise)} />
            <Pair label="Outstanding principal" value={money(receipt.outstandingPrincipalPaise)} />
            <Pair label="Installments left" value={String(receipt.remainingInstallments)} />
          </FinancialSummaryCard>
          <Action label="View commitment" onPress={() => from === 'details' && router.canGoBack() ? router.back() :
            router.replace({ pathname: '/commitments/[id]', params: { id } })} />
        </> : !data || failed || !item ? <Loading failed={failed} refresh={refresh} /> :
          data.detail.conflict ? <GlassCard><Text style={ui.error}>Review the loan balance and past allocations before making another payment.</Text></GlassCard> :
          !item.active || !next ? <GlassCard><Text style={ui.body}>No payable installment.</Text></GlassCard> : <>
            <Text accessibilityRole="header" style={ui.title}>{item.name}</Text>
            <FinancialSummaryCard>
              <Text style={ui.body}>Installment {next.installment} · {item.next_due_date || 'Not scheduled'}</Text>
              <Text style={ui.total} numberOfLines={1} adjustsFontSizeToFit>{money(next.remaining)}</Text>
              <Text style={ui.meta}>Remaining on this installment</Text>
              <Pair label="Scheduled" value={money(next.emiPaise)} />
              <Pair label="Already applied" value={money(next.paid)} />
              {item.amount_paise !== next.emiPaise && <Pair label="Reminder amount" value={money(item.amount_paise)} />}
            </FinancialSummaryCard>
            <GlassCard>
              <Field label="Payment amount (₹)" numeric value={currentAmount} change={setAmount} hint="0.00" />
              <Text style={ui.meta}>Interest is applied first. Any excess stays unapplied.</Text>
              <Field label="Payment date" hint="YYYY-MM-DD" value={date} change={setDate} />
              {item.frequency !== 'one_time' && data.detail.open > 1 && <>
                <Field label="Next due date override" value={override} change={setOverride} hint="YYYY-MM-DD" />
                <Text style={ui.meta}>{item.frequency === 'custom' ? 'Required when this installment is fully paid.' :
                  'Leave blank for automatic scheduling. Partial payments keep the current date.'}</Text>
              </>}
              <Field multiline label="Notes (optional)" value={notes} change={setNotes} hint="Reference or note" />
            </GlassCard>
            <GlassCard>
              <Text style={ui.heading}>Pay from account</Text>
              {!data.accounts.length && <Text style={ui.body}>Add an account in Accounts first.</Text>}
              <View style={ui.row}>{data.accounts.map(a => <GlassChoice key={a.id} label={a.name + ' · ' + a.type}
                radio selected={a.id === selectedAccount?.id} onPress={() => setAccount(a.id)} />)}</View>
              <Text style={ui.heading}>Expense category</Text>
              {!data.categories.length && <Text style={ui.body}>No expense categories available.</Text>}
              <View style={ui.row}>{data.categories.map(c => <GlassChoice key={c.id} label={c.name}
                radio selected={c.id === selectedCategory?.id} onPress={() => setCategory(c.id)} />)}</View>
            </GlassCard>
            {!review && !!error && <Text accessibilityRole="alert" style={ui.error}>{error}</Text>}
            <Action label="Review payment" disabled={busy || !selectedAccount || !selectedCategory} onPress={check} />
          </>}
      </ScrollView>
    </KeyboardAvoidingView>
    {review && <Sheet title="Review payment" busy={busy}
      close={() => { if (!locked.current) { setReview(undefined); clear(); } }}
      footer={<>
        {!!error && <Text style={ui.error} accessibilityRole="alert">{error}</Text>}
        <Action label={busy ? 'Recording…' : 'Confirm payment'} onPress={confirm} disabled={busy} />
      </>}>
      <Text style={ui.heading}>{item?.name}</Text>
      <Text style={ui.body}>Installment {review.request.reviewed.installment} · {date}</Text>
      <Pair label="From" value={selectedAccount?.name ?? ''} />
      <Pair label="Category" value={selectedCategory?.name ?? ''} />
      <Pair label="Account payment" value={money(review.request.paymentAmountPaise)} />
      <Pair label="Principal" value={money(review.principalPaidPaise)} />
      <Pair label="Interest" value={money(review.interestPaidPaise)} />
      <Pair label="Unapplied" value={money(review.unappliedPaise)} />
      {!!override && <Pair label="Next due" value={override} />}
      {!!notes && <Text style={ui.body}>{notes}</Text>}
      <Text style={ui.meta}>Records one linked transaction. Only allocated interest counts as spending. Review eligible corrections and excess in payment history. Card payments are locked.</Text>
    </Sheet>}
  </GlassScreen>;
}
