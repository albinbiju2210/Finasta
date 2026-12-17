import { GlassGroup } from '@/components/glass-motion';
import { useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { reserve, resume } from '@/core/pending';
import { paise, review, todayLocal, type Agreement, type Command, type Dashboard,
  type Movement, type Side } from '@/core/personal';
import { Action, money, ui } from './account-ui';
import { GlassChoice, GlassInput } from './glass';
import { Sheet } from './budget-sheet';
import { amountInput } from './transaction-model';

export type Edit = { action: Command['action']; original?: Movement };
export function DebtSheet({ data, edit, agreement, side, close, done }: {
  data: Dashboard; edit: Edit; agreement?: Agreement; side: Side;
  close: () => void; done: (id: string, message: string, error?: boolean) => void;
}) {
  const db = useSQLiteContext();
  const { action, original } = edit;
  const [key] = useState(() => 'debt_' + Date.now() + '_' + Math.random().toString(36).slice(2));
  const [party, choose] = useState('');
  const [search, searchFor] = useState('');
  const [name, rename] = useState('');
  const [date, changeDate] = useState(todayLocal);
  const [due, changeDue] = useState(agreement?.due ?? '');
  const [notes, changeNotes] = useState(action === 'edit' ? agreement?.notes ?? '' : '');
  const [reason, explain] = useState('');
  const [account, select] = useState(original?.account_id ?? (data.accounts.length === 1 ? data.accounts[0].id : ''));
  const [principal, setPrincipal] = useState(original ? amountInput(original.principal) : '');
  const [interest, setInterest] = useState(original ? amountInput(original.interest) : '0');
  const [check, show] = useState<{ command: Command; result: ReturnType<typeof review> }>();
  const [error, warn] = useState('');
  const [busy, block] = useState(false);
  const lock = useRef(false);
  const opening = action === 'open';
  const financial = opening || action === 'pay' || action === 'replace' || action === 'reverse';
  const amounts = financial && action !== 'reverse';
  const title = { open: side === 'owe' ? 'Borrow money' : 'Lend money',
    pay: side === 'owe' ? 'Repay' : 'Collect', archive: 'Archive', restore: 'Restore',
    edit: 'Edit agreement', reverse: 'Reverse entry', replace: 'Correct entry' }[action];

  function command(): Command {
    const common = { key, date: original || !financial ? todayLocal() : date, notes };
    const existing = { ...common, agreement: agreement?.id ?? '', version: agreement?.version ?? 0 };
    if (action === 'edit') return { ...existing, action, due };
    if (action === 'archive' || action === 'restore') return { ...existing, action };
    if (action === 'reverse') return { ...existing, action, original: original!.id, reason };
    if (!data.accounts.some(a => a.id === account)) throw new Error('Choose an active account.');
    const values = { account, principal: paise(principal), interest: paise(interest) };
    if (action === 'open') return { ...common, ...values, action, name, party: party || undefined, side, due };
    if (action === 'replace') return { ...existing, ...values, action, original: original!.id, reason };
    return { ...existing, ...values, action };
  }

  async function submit() {
    if (lock.current) return;
    warn('');
    try {
      if (!check) {
        const input = command();
        show({ command: input, result: review(input, agreement, original) });
        return;
      }
      lock.current = true;
      block(true);
      const key = check.command.key;
      try {
        await reserve(db, check.command);
        const id = await resume(db, key);
        done(id, financial ? 'Recorded in Activity.' : 'Agreement updated.');
      } catch (error) {
        done(agreement?.id ?? '', error instanceof Error ? error.message : 'Check the saved confirmation.', true);
      }
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Unable to save. Check the agreement and retry.');
    } finally {
      lock.current = false;
      block(false);
    }
  }

  function field(label: string, value: string, update: (value: string) => void, hint = '', numeric = false) {
    return <View style={ui.group}>
      <Text style={ui.body}>{label}</Text>
      <GlassInput accessibilityLabel={label} value={value} onChangeText={update}
        placeholder={hint} returnKeyType="done" keyboardType={numeric ? 'decimal-pad' : 'default'} />
    </View>;
  }
  const people = data.parties.filter(a => a.name.toLowerCase().includes(search.toLowerCase()));
  const person = agreement?.name ?? data.parties.find(p => p.party_id === party)?.name ?? name;
  return <Sheet title={check ? 'Confirm · ' + title : title} busy={busy} close={() => { if (!lock.current) close(); }}
    footer={<View style={ui.group}>
      {!!error && <Text style={ui.error} accessibilityRole="alert">{error}</Text>}
      {check && <Action light label="Change details" disabled={busy} onPress={() => { show(undefined); warn(''); }} />}
      <Action label={busy ? 'Saving…' : check ? 'Confirm' : 'Review'} disabled={busy} onPress={submit} />
    </View>}>
    {check ? <>
      <Text style={ui.heading}>{person}</Text>
      <Text style={ui.meta}>{side === 'owe' ? 'Money I owe' : 'Owed to me'} · {check.command.date}</Text>
      {financial ? <>
        {original && <Text style={ui.body}>Reverse {original.day} · {original.account} · {money(check.result.undo)}</Text>}
        {amounts && <View style={ui.group}>
          <Text style={ui.meta}>Account change · {data.accounts.find(a => a.id === account)?.name}</Text>
          <Text style={ui.heading}>{check.result.movement > 0 ? '+' : ''}{money(check.result.movement)}</Text>
          <Text style={ui.body}>Principal {money(paise(principal))} · Interest {money(paise(interest))}</Text>
        </View>}
        <Text style={ui.body}>{check.result.metric} adjustment · {money(check.result.contribution)}</Text>
        <Text style={ui.name}>Outstanding after · {money(check.result.remaining)}</Text>
        {!check.result.remaining && action !== 'reverse' && <Text style={ui.body}>Confirm full settlement, including any final interest.</Text>}
        {opening && <Text style={ui.meta}>Only confirm a new movement. Don’t enter funds already in a balance or transaction.</Text>}
      </> : <Text style={ui.body}>No account movement. All financial history will be retained.</Text>}
      {(opening || action === 'edit') && <Text style={ui.body}>Due · {due || 'Unscheduled'}</Text>}
      {!!notes && <Text style={ui.meta}>{notes}</Text>}
      {!!reason && <Text style={ui.meta}>{reason}</Text>}
    </> : <>
      {opening ? <>
        <Text style={ui.body}>{side === 'owe' ? 'Lender' : 'Borrower'}</Text>
        {data.parties.length > 8 && field('Find person',search,searchFor)}
        {!!data.parties.length && <GlassGroup style={ui.row}>
          <GlassChoice label="New person" selected={!party} onPress={() => choose('')} />
          {people.slice(0,8).map(p => <GlassChoice key={p.party_id} style={{maxWidth:"100%"}} label={p.name + ' · ' + p.party_id.slice(-4)}
            selected={party === p.party_id} onPress={() => choose(p.party_id)} />)}
        </GlassGroup>}
        {!party && field('Person name',name,rename,'Full name')}
      </> : <>
        <Text style={ui.name}>{person}</Text>
        <Text style={ui.body}>Outstanding · {money(agreement!.outstanding)}</Text>
      </>}
      {original && <>
        <Text style={ui.meta}>Original · {original.day} · {original.account}</Text>
        <Text style={ui.body}>Principal {money(original.principal)} · Interest {money(original.interest)}</Text>
        <Text style={ui.meta}>The full original is reversed today{action === 'replace' ? ' and replaced with the values below' : ''}. Restore archived accounts before reversing.</Text>
        {field('Correction reason',reason,explain)}
      </>}
      {amounts && <>
        {field('Principal (₹)',principal,setPrincipal,'0.00',true)}
        {action === 'pay' && <GlassChoice label="Full principal" selected={principal === amountInput(agreement!.outstanding)}
          onPress={() => setPrincipal(amountInput(agreement!.outstanding))} />}
        {!opening && original?.kind !== 'advance' && <>
          {field('Interest (₹)',interest,setInterest,'0.00',true)}
          <Text style={ui.meta}>Enter actual interest only. For interest alone, set principal to 0. No automatic accrual.</Text>
        </>}
        <Text style={ui.body}>Account</Text>
        <GlassGroup style={ui.row}>{data.accounts.map(a => <GlassChoice key={a.id} style={{maxWidth:"100%"}} label={a.name}
          selected={account === a.id} onPress={() => select(a.id)} />)}</GlassGroup>
        {!data.accounts.length && <Text style={ui.error}>Create or restore a cash, bank or wallet account first.</Text>}
        {!original && field('Movement date',date,changeDate,'YYYY-MM-DD')}
      </>}
      {(opening || action === 'edit') && field('Due date (optional)',due,changeDue,'YYYY-MM-DD')}
      {(amounts || action === 'edit') && field('Notes',notes,changeNotes,'Optional terms or reference')}
      {(action === 'archive' || action === 'restore') && <Text style={ui.body}>{title} this settled record? History is preserved.</Text>}
    </>}
  </Sheet>;
}
