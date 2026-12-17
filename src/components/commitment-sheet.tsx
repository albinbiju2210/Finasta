import { GlassGroup } from '@/components/glass-motion';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Action, money, ui } from './account-ui';
import { Sheet } from './budget-sheet';
import { GlassChoice } from './glass';
import { Field, Pair, useSubmission } from './commitment-ui';
import {
  createCommitment, cycles, editCommitment, kinds, prepare, toggleArchive, type Commitment, type Draft,
} from './commitment-model';
import { localDay } from './transaction-model';

export type Task = { kind: 'new' } | { kind: 'edit' | 'archive'; item: Commitment };

function Choices<T extends string>({ label, options, value, change }: {
  label: string; options: Record<T, string>; value: T; change: (key: T) => void;
}) {
  return <View style={ui.group}>
    <Text style={ui.name}>{label}</Text>
    <GlassGroup style={ui.row}>{(Object.keys(options) as T[]).map(key =>
      <GlassChoice key={key} label={options[key]} selected={value === key} onPress={() => change(key)} />)}
    </GlassGroup>
  </View>;
}

export function CommitmentSheet({ task, close, saved }: {
  task: Task; close: () => void; saved: (message: string) => void;
}) {
  const db = useSQLiteContext();
  const item = task.kind === 'new' ? undefined : task.item;
  const [draft, setDraft] = useState<Draft>({
    name: item?.name ?? '', notes: item?.description ?? '', provider: item?.provider ?? '',
    kind: 'emi', amount: '', start: localDay(), due: '', end: '', frequency: 'monthly',
    tracked: false, principal: '', rate: '', months: '', method: 'reducing',
  });
  const [review, setReview] = useState<ReturnType<typeof prepare>>();
  const [editing, setEditing] = useState(false);
  const { busy, submit, error, locked } = useSubmission();
  const archive = task.kind === 'archive';
  const title = archive ? (item?.active ? 'Archive' : 'Restore') : item ? 'Edit commitment' : 'New commitment';
  const field = (key: keyof Pick<Draft, 'name' | 'provider' | 'amount' | 'start' | 'due' | 'end' | 'principal' | 'rate' | 'months' | 'notes'>,
    label: string, hint: string, numeric = false) =>
    <Field label={label} hint={hint} value={draft[key]} numeric={numeric} change={text => setDraft(d => ({ ...d, [key]: text }))} />;

  function save() {
    void submit(async () => {
      if (archive && item) {
        await toggleArchive(db, item);
        saved(item.active ? 'Commitment archived.' : 'Commitment restored.');
      } else if (item) {
        if (!draft.name.trim()) throw new Error('Enter a commitment name.');
        if (!editing) { setEditing(true); return; }
        await editCommitment(db, item, draft);
        saved('Commitment updated.');
      } else {
        if (!review) { setReview(prepare(draft)); return; }
        await createCommitment(db, draft);
        saved('Commitment created.');
      }
    });
  }
  const confirming = !!review || editing;
  return <Sheet key={String(confirming)} title={confirming ? 'Review' : title} busy={busy}
    close={() => { if (!locked.current) close(); }} footer={<>
      {!!error && <Text accessibilityRole="alert" style={ui.error}>{error}</Text>}
      <Action disabled={busy} label={busy ? 'Saving…' : archive ? 'Confirm ' + title.toLowerCase() :
        editing ? 'Save changes' : review ? 'Create commitment' : 'Review'} onPress={save} />
    </>}>
    {archive && item ? <>
      <Text style={ui.heading}>{item.name}</Text>
      <Text style={ui.body}>{item.active ? 'Remove from active obligations and upcoming reminders?' :
        'Return to active obligations with the existing due date?'}</Text>
      <Text style={ui.meta}>Balances, schedules and payment history stay unchanged.</Text>
    </> : confirming ? <>
      <Text style={ui.heading}>{draft.name.trim()}</Text>
      {!!draft.provider.trim() && <Text style={ui.body}>{draft.provider.trim()}</Text>}
      {review && <>
        <Pair label={kinds[review.kind]} value={money(review.amount)} />
        <Pair label="Frequency" value={cycles[review.frequency]} />
        <Pair label="Start" value={review.start} />
        <Pair label="Next due" value={review.due || 'Not scheduled'} />
        {!!review.end && <Pair label="End" value={review.end} />}
        {review.loan && <>
          <Pair label="Principal" value={money(review.loan.principalPaise)} />
          <Pair label="Annual rate" value={review.loan.annualInterestRate + '% · ' + review.loan.interestMethod} />
          <Pair label="Term" value={review.loan.tenureMonths + ' months'} />
          <Pair label="Calculated EMI" value={money(review.calculated!)} />
          {review.calculated !== review.amount && <Text style={ui.error}>The entered amount differs from the calculated EMI. Reminders use the entered amount. Payments follow the loan schedule.</Text>}
        </>}
        {!review.loan && <Text style={ui.meta}>Reminder only. No payment schedule or account entry will be created.</Text>}
      </>}
      {!!draft.notes.trim() && <Text style={ui.body}>{draft.notes.trim()}</Text>}
      <Action label="Back to form" light disabled={busy} onPress={() => { setReview(undefined); setEditing(false); }} />
    </> : <>
      {field('name', 'Name', 'Vehicle loan or rent')}
      {field('provider', 'Lender or provider (optional)', 'Provider name')}
      {item ? <Text style={ui.meta}>Editing these details keeps the original terms, dates and history intact.</Text> : <>
        <Choices label="Type" options={kinds} value={draft.kind} change={kind => setDraft({ ...draft, kind })} />
        {draft.kind === 'emi' && <GlassGroup style={ui.row}>
          <GlassChoice label="Reminder only" selected={!draft.tracked} onPress={() => setDraft({ ...draft, tracked: false })} />
          <GlassChoice label="Track loan" selected={draft.tracked} onPress={() => setDraft({ ...draft, tracked: true })} />
        </GlassGroup>}
        {field('amount', draft.kind === 'emi' ? 'EMI amount (₹)' : 'Amount (₹)', '0.00', true)}
        {draft.kind === 'emi' && draft.tracked && <>
          {field('principal', 'Original principal (₹)', '0.00', true)}
          {field('rate', 'Annual interest rate (%)', '0', true)}
          {field('months', 'Term in months', '12', true)}
          <Choices label="Interest" value={draft.method} options={{ reducing: 'Reducing balance', flat: 'Flat interest' }}
            change={method => setDraft({ ...draft, method })} />
        </>}
        <Choices label="Frequency" options={cycles} value={draft.frequency}
          change={frequency => setDraft({ ...draft, frequency })} />
        {field('start', 'Start date', 'YYYY-MM-DD')}
        {field('due', 'Next due date (optional)', 'YYYY-MM-DD')}
        {field('end', 'End date (optional)', 'YYYY-MM-DD')}
      </>}
      {field('notes', 'Notes (optional)', 'Reference or reminder')}
    </>}
  </Sheet>;
}
