import { GlassGroup } from '@/components/glass-motion';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import {
  cancelSavingsGoal, createSavingsGoal, goalIcons, savingHistory, adjustSaving, recordSavingsContribution,
  setSavingsArchived, setSavingsGoalPaused, updateSavingsGoal, validateGoal,
  type GoalIcon, type SavingLine, type SavingsGoal,
} from '@/core/savings-goals';
import { palette } from '@/constants/theme';
import { Action, money, ui } from './account-ui';
import { Sheet } from './budget-sheet';
import { GlassChoice, GlassInput } from './glass';
import { amountInput, localDay, parseAmount } from './transaction-model';
import { goalState, savingsAmount, savingsProgress, submitOnce } from './savings-model';

type Operation = 'create' | 'details' | 'edit' | 'contribute' | 'pause' | 'resume' | 'archive' | 'restore' | 'cancel';
export type SavingsTask = { kind: 'create' } | { kind: Exclude<Operation, 'create'>; goal: SavingsGoal };
type Props = { task: SavingsTask; close: () => void; saved: (message: string, id: string) => void };
const titles = {
  create: 'New savings goal', details: 'Goal details', edit: 'Edit goal', contribute: 'Log contribution',
  pause: 'Pause goal', resume: 'Resume goal', archive: 'Archive goal', restore: 'Restore goal', cancel: 'Cancel goal',
};
const explanation = {
  pause: 'This goal leaves active totals until you resume it. Your history stays available.',
  resume: 'This goal will count toward active totals and can receive contributions again.',
  archive: 'Move this goal to Archived and hide it from reports. Restoring keeps its status and history.',
  restore: 'Return this goal to its previous list with the same status and history.',
  cancel: 'Cancellation is permanent. Past contributions remain visible. Archive instead if you may return to this goal.',
};
const tracking = 'Tracking only. No account balance, income or spending will change.';

function Field({ label, value, onChange, hint, amount }: {
  label: string; value: string; onChange: (value: string) => void; hint: string; amount?: boolean;
}) {
  return <View style={ui.group}>
    <Text style={ui.name}>{label}</Text>
    <GlassInput accessibilityLabel={label} value={value} onChangeText={onChange} placeholder={hint}
      keyboardType={amount ? 'decimal-pad' : 'default'} />
  </View>;
}

function Details({ goal, choose, saved }: { saved:(message:string,id:string)=>void; goal: SavingsGoal; choose: (mode: Operation) => void }) {
  const db = useSQLiteContext();
  const [rows, setRows] = useState<SavingLine[]>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let valid = true;
    savingHistory(db, goal.id).then(items => {
      if (valid) setRows(items);
    }).catch(() => { if (valid) setFailed(true); });
    return () => { valid = false; };
  }, [db, goal.id, retry]);
  const { percent, remaining } = savingsProgress(goal.contributed_paise, goal.target_amount_paise);
  const [limit,more]=useState(8);
  const [line,select]=useState<SavingLine|'withdraw'>();
  const [amount,setAmount]=useState('');
  const [day,setDay]=useState(localDay());
  const [notes,setNotes]=useState('');
  const [error,warn]=useState('');
  const [busy,block]=useState(false);
  const lock=useRef(false);
  const [request,key]=useState('');
  const [review,confirm]=useState<'save'|'reverse'>();
  function open(row?:SavingLine) {
    select(row??'withdraw'); setDay(row?.contributed_at.slice(0,10)??localDay());
    setAmount(row?amountInput(Math.abs(row.amount_paise)):'');setNotes(row?.notes??'');
    key('saving_'+Date.now()+'_'+Math.random());warn('');confirm(undefined);
  }
  if(line){
    const original=line==='withdraw'?undefined:line;
    const direction=original&&original.amount_paise>0?1:-1;
    const preview=review==='reverse'?0:parseAmount(amount);
    const projected=preview===null?null:goal.contributed_paise-(original?.amount_paise??0)+direction*preview;
    const valid=projected!==null&&Number.isSafeInteger(projected)&&projected>=0;
    const submit=()=>void submitOnce(lock,async()=>{
      block(true);warn('');
      try{
        await adjustSaving(db,{goalId:goal.id,request,day,notes,expected:goal.contributed_paise,
          previousId:original?.id,reverse:review==='reverse',amount:review==='reverse'?Math.abs(original!.amount_paise):savingsAmount(amount)});
        saved('Savings updated.',goal.id);
      }catch(e){warn(e instanceof Error&&!/sqlite|constraint|database/i.test(e.message)?e.message:'Check savings history before trying again.');confirm(undefined);}
      finally{block(false);}
    });
    return <>
      <Text style={ui.heading}>{original?'Correct ':''}{direction===1?'Contribution':'Withdrawal'}</Text>
      <Text style={ui.body}>{goal.name} · {money(goal.contributed_paise)} saved</Text>
      <Text style={ui.meta}>{tracking}</Text>
      {review?<><Text style={ui.body}>{review==='reverse'?'Reverse original '+money(original!.amount_paise):amount+' INR · '+day}{notes.trim()?' · '+notes.trim():''}</Text>
        <Text style={ui.name}>{valid?'Saved after · '+money(projected):'Check the amount and available savings.'}</Text>
        <Action disabled={busy||!valid} label={review==='reverse'?'Confirm reversal':'Confirm change'} onPress={submit}/>
        <Action light disabled={busy} label="Back to form" onPress={()=>confirm(undefined)}/></>:<>
        <Field amount label="Amount (₹)" value={amount} onChange={setAmount} hint="0.00"/>
        <Field label="Date" value={day} onChange={setDay} hint="YYYY-MM-DD"/>
        <Field label="Note" value={notes} onChange={setNotes} hint="Optional description"/>
        {!!error&&<Text accessibilityRole="alert" style={ui.error}>{error}</Text>}
        <Action label="Review change" onPress={()=>confirm('save')}/>
        {original&&<Action destructive label="Reverse original" onPress={()=>confirm('reverse')}/>}
        <Action light label="Back to goal" onPress={()=>select(undefined)}/>
      </>}
    </>;
  }
  const editable = goal.status === 'active' || goal.status === 'paused';
  return <>
    <View style={ui.group}>
      <Text style={ui.heading}>{goal.name}</Text>
      <Text style={ui.meta}>{goal.archived ? 'Archived · ' : ''}{goalState(goal, localDay())} · {percent}%</Text>
      <Text style={ui.name}>{money(goal.contributed_paise)} of {money(goal.target_amount_paise)}</Text>
      <Text style={ui.body}>{money(remaining)} remaining</Text>
      <Text style={ui.meta}>Started {goal.start_date} · {goal.target_date ? 'Due ' + goal.target_date : 'No target date'}</Text>
      {goal.description && <Text style={ui.body}>{goal.description}</Text>}
    </View>
    {!goal.archived && goal.status === 'active' &&
      <Action label="Log contribution" onPress={() => choose('contribute')} />}
    <View style={ui.row}>
      {!goal.archived && editable && <>
        <Action light label="Edit goal" onPress={() => choose('edit')} />
        <Action light label={goal.status === 'active' ? 'Pause' : 'Resume'}
          onPress={() => choose(goal.status === 'active' ? 'pause' : 'resume')} />
      </>}
      <Action light label={goal.archived ? 'Restore' : 'Archive'} onPress={() => choose(goal.archived ? 'restore' : 'archive')} />
    </View>
      {!goal.archived&&goal.status!=='cancelled'&&goal.contributed_paise>0&&<Action light label="Withdraw" onPress={()=>open()}/>}
    <Text style={ui.heading}>Savings history</Text>
    {failed ? <>
      <Text accessibilityRole="alert" style={ui.error}>Could not load contributions.</Text>
      <Action label="Retry" onPress={() => { setFailed(false); setRetry(n => n + 1); }} />
    </> : !rows ? <ActivityIndicator accessibilityLabel="Loading history" color={palette.text} /> :
      !rows.length ? <Text style={ui.body}>No contributions yet.</Text> : <>
        <Text style={ui.meta}>{rows.length} recorded · Includes corrections</Text>
        {rows.slice(0,limit).map(row => <View key={row.id} style={ui.group}>
          <View style={[ui.row, ui.between]}>
            <Text style={ui.body}>{row.contributed_at} · {row.previous?'Original':row.reversed?'Reversed':row.amount_paise<0?'Withdrawal':'Contribution'}</Text>
            <Text style={ui.name}>{money(row.amount_paise)}</Text>
          </View>
          {!row.previous&&!row.reversed&&!goal.archived&&goal.status!=='cancelled'&&<Action light label="Correct or reverse" onPress={()=>open(row)}/>}
          {row.notes && <Text style={ui.meta}>{row.notes}</Text>}
        </View>)}
        {rows.length>limit&&<Action light label="More history" onPress={()=>more(limit+8)}/>}
      </>}
    {!goal.archived && editable && <Action label="Cancel goal" destructive onPress={() => choose('cancel')} />}
  </>;
}

type Review = { lines: string[]; save: () => Promise<string>; message: string };

export function SavingsSheet({ task, close, saved }: Props) {
  const db = useSQLiteContext();
  const goal = 'goal' in task ? task.goal : undefined;
  const [mode, setMode] = useState<Operation>(task.kind);
  const [name, setName] = useState(goal?.name ?? '');
  const [target, setTarget] = useState(goal ? amountInput(goal.target_amount_paise) : '');
  const [date, setDate] = useState(goal?.target_date ?? '');
  const [description, setDescription] = useState(goal?.description ?? '');
  const [icon, setIcon] = useState<GoalIcon>(goal?.icon ?? 'Goal');
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<Review>();
  const lock = useRef(false);
  const form = mode === 'create' || mode === 'edit' || mode === 'contribute';

  function prepare(): Review {
    const today = localDay();
    if (mode === 'create' || mode === 'edit') {
      const input = { name: name.trim(), targetAmountPaise: savingsAmount(target), targetDate: date.trim() || null,
        startDate: goal?.start_date ?? today, description: description.trim(), icon };
      validateGoal(input);
      const initialPaise = goal ? 0 : savingsAmount(amount, true);
      const total = goal?.contributed_paise ?? initialPaise;
      return {
        lines: [input.name, 'Target ' + money(input.targetAmountPaise), 'Saved ' + money(total),
          input.targetDate ? 'Due ' + input.targetDate : 'No target date', icon, input.description,
          total >= input.targetAmountPaise ? 'This will complete the goal and close it to further contributions.' : '',
          initialPaise ? tracking : ''],
        save: async () => {
          if (!goal) return createSavingsGoal(db, { ...input, initialPaise });
          await updateSavingsGoal(db, goal.id, input);
          return goal.id;
        },
        message: goal ? 'Goal updated.' : 'Goal created.',
      };
    }
    if (!goal || mode === 'details') throw new Error('Choose a goal.');
    if (mode === 'contribute') {
      const amountPaise = savingsAmount(amount);
      const request='saving_'+Date.now()+'_'+Math.random();
      const total = goal.contributed_paise + amountPaise;
      if (!Number.isSafeInteger(total)) throw new Error('Contribution total is too large.');
      return {
        lines: [goal.name, 'Add ' + money(amountPaise) + ' · ' + today, 'New saved amount ' + money(total),
          notes.trim(), total >= goal.target_amount_paise ? 'This will complete the goal. The full amount will be recorded.' : '',
          tracking],
        save: async () => {
          await recordSavingsContribution(db, { goalId: goal.id, amountPaise, contributedAt: today, request, notes });
          return goal.id;
        },
        message: 'Contribution recorded.',
      };
    }
    return {
      lines: [goal.name, explanation[mode]],
      save: async () => {
        if (mode === 'cancel') await cancelSavingsGoal(db, goal.id);
        else if (mode === 'archive' || mode === 'restore') await setSavingsArchived(db, goal.id, mode === 'archive');
        else await setSavingsGoalPaused(db, goal.id, mode === 'pause');
        return goal.id;
      },
      message: ({ pause: 'Goal paused.', resume: 'Goal resumed.', archive: 'Goal archived.',
        restore: 'Goal restored.', cancel: 'Goal cancelled.' })[mode],
    };
  }

  function submit() {
    void submitOnce(lock, async () => {
      setError('');
      try {
        if (form && !review) { setReview(prepare()); return; }
        const change = review ?? prepare();
        setBusy(true);
        const id = await change.save();
        saved(change.message, id);
      } catch (err) {
        setError(err instanceof Error && !/sqlite|database|native/i.test(err.message)
          ? err.message : 'Unable to save. Please try again.');
      } finally { setBusy(false); }
    });
  }

  const action = mode === 'create' ? 'Create goal' : mode === 'edit' ? 'Save changes' :
    mode === 'contribute' ? 'Confirm contribution' : 'Confirm ' + titles[mode].toLowerCase();
  return <Sheet key={review ? 'review' : mode} title={review ? 'Review' : titles[mode]} busy={busy}
    close={() => { if (!lock.current) close(); }}
    footer={mode !== 'details' && <>
      {!!error && <Text style={ui.error} accessibilityRole="alert">{error}</Text>}
      <Action label={busy ? 'Saving…' : form && !review ? 'Review' : action}
        disabled={busy} destructive={mode === 'cancel'} onPress={submit} />
    </>}>
    {review ? <>
      {review.lines.filter(Boolean).map((line, index) =>
        <Text key={index} style={index === 0 ? ui.heading : ui.body}>{line}</Text>)}
      <Action light label="Back to form" disabled={busy} onPress={() => { setReview(undefined); setError(''); }} />
    </> : mode === 'details' && goal ? <Details goal={goal} choose={setMode} saved={saved} /> :
      mode === 'contribute' && goal ? <>
        <Text style={ui.heading}>{goal.name}</Text>
        <Text style={ui.body}>{money(goal.contributed_paise)} saved of {money(goal.target_amount_paise)}</Text>
        <Text style={ui.meta}>{tracking}</Text>
        <Field amount label="Amount (₹)" hint="0.00" value={amount} onChange={setAmount} />
        <Field label="Note (optional)" hint="What did you set aside?" value={notes} onChange={setNotes} />
      </> : mode === 'create' || mode === 'edit' ? <>
        <Field label="Goal name" hint="Emergency fund" value={name} onChange={setName} />
        <Field amount label="Target amount (₹)" hint="0.00" value={target} onChange={setTarget} />
        {!goal && <>
          <Field amount label="Initial savings (₹, optional)" hint="0.00" value={amount} onChange={setAmount} />
          <Text style={ui.meta}>Recorded as a contribution today. {tracking}</Text>
        </>}
        <Field label="Target date (optional)" hint="YYYY-MM-DD" value={date} onChange={setDate} />
        <Field label="Description (optional)" hint="What are you saving for?" value={description} onChange={setDescription} />
        <Text style={ui.name}>Icon</Text>
        <GlassGroup style={ui.row}>{goalIcons.map(item =>
          <GlassChoice key={item} label={item} selected={icon === item} onPress={() => setIcon(item)} />)}</GlassGroup>
      </> : mode !== 'details' && mode !== 'contribute' && <>
        <Text style={ui.heading}>{goal?.name}</Text>
        <Text style={ui.body}>{explanation[mode]}</Text>
      </>}
  </Sheet>;
}
