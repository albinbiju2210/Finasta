import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { acknowledgeSubmission, commitOnce, outstanding, reserve, type Submission, type Ticket } from '../core/submissions';
import { lockedSpending } from '../core/closed-spending';
import { Action, money, ui } from './account-ui';

export function useSubmission(kind: Submission['kind'], onPosted: () => void, onDone?: () => void,card?:string) {
  const db = useSQLiteContext();
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [busy,setBusy] = useState(true);
  const [error,setError] = useState('');
  const lock = useRef(false);
  const refresh = useCallback(async () => {
    setTicket(await outstanding(db, kind,card));
  }, [db,kind,card]);
  const run = useCallback(async (work: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (cause) {
      setError(cause instanceof Error && (cause.message === lockedSpending || /^Card |balance exceeds|archived account/i.test(cause.message)) ? cause.message :
        'Save status needs review. Check the receipt or reopen before retrying.');
      try { await refresh(); } catch { /* The reservation also guards the next attempt. */ }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  },[refresh]);
  useEffect(() => { void Promise.resolve().then(() => run(refresh)); },[run,refresh]);

  const post = async (item: Ticket) => {
    const result = await commitOnce(db,item);
    setTicket({...item,result});
    onPosted();
  };
  const submit = (command: Submission) => run(async () => {
    const item = await reserve(db, command);
    setTicket(item);
    await post(item);
  });
  const review = ticket && <View style={{gap:10}}>
    <Text accessibilityRole="alert" style={ui.name}>
      {ticket.result ? 'Saved once' : 'Unposted submission'} · {money(ticket.command.input.amountPaise)}
    </Text>
    <Text style={ui.body}>{ticket.command.input.description} · {ticket.command.input.occurredAt.slice(0,10)}</Text>
    {ticket.result ? <Text selectable style={ui.meta}>Receipt {ticket.result}</Text> :
      <Action disabled={busy} label="Retry this submission" onPress={() => run(() => post(ticket))} />}
    <Action light disabled={busy} label={ticket.result ? 'Done · allow a new entry' : 'Discard unposted submission'}
      onPress={() => run(async () => {
        await acknowledgeSubmission(db,ticket);
        setTicket(null);
        if (ticket.result) onDone?.();
      })} />
  </View>;
  return { submit, busy, review, error };
}
