import { revisePlan, receipts, linkReceipt, periods as forecastPeriods, type Command, type Receipt } from '../core/plan-revisions';
import { useAccountRead , Action, money, ui } from './account-ui';
import { useCallback } from 'react';
import { GlassGroup } from '@/components/glass-motion';
import { useRef, useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { archived, createIncomePlan, type IncomePlan } from '@/core/income-plans';
import { createIncomeTarget, occurrenceDates } from '@/core/income-reporting';
import { Sheet } from './budget-sheet';
import { GlassChoice, GlassInput } from './glass';
import { cycles, draft, frequency, periods, prepare, sources, status } from './income-model';
import { submitOnce } from './savings-model';

export function Pages<T>({ items, render, empty }: {
  items: T[]; render: (item: T) => ReactNode; empty: string;
}) {
  const [index, set] = useState(0);
  const start = index >= items.length ? 0 : index;
  if (!items.length) return <Text style={ui.meta}>{empty}</Text>;
  return <>
    {items.slice(start, start + 6).map(render)}
    {items.length > 6 && <View style={[ui.row, ui.between]}>
      <GlassChoice label="Previous" selected={false} onPress={() => set(start - 6)} disabled={!start} />
      <Text style={ui.meta}>{start + 1}–{Math.min(start + 6, items.length)} / {items.length}</Text>
      <GlassChoice label="Next" selected={false} onPress={() => set(start + 6)} disabled={start + 6 >= items.length} />
    </View>}
  </>;
}

export type Mode = { action: 'New plan' | 'New target' } | { action: 'Details'; plan: IncomePlan };

export function IncomeSheet({ mode, close, saved, today, from, to }: {
  mode: Mode; close: () => void; saved: (message: string) => void; today: string; from: string; to: string;
}) {
  const db = useSQLiteContext();
  const plan = mode.action === 'Details' ? mode.plan : undefined;
  const target = mode.action === 'New target';
  const [editing, edit] = useState(!plan);
  const [command, confirm] = useState<Command>();
  const [form, set] = useState(() => draft(plan));
  const [period, choose] = useState<typeof periods[number]>('monthly');
  const [error, warn] = useState('');
  const [busy, block] = useState(false);
  const lock = useRef(false);

  function save() {
    void submitOnce(lock, async () => {
      block(true);
      warn('');
      try {
        if (plan && command) {
          await revisePlan(db,plan,command);
          saved('Plan updated. Earlier dates are preserved.');
          return;
        }
        const input = prepare(form);
        if (target) await createIncomeTarget(db, { name: input.name, targetAmountPaise: input.expectedAmountPaise,
          startDate: input.startDate, endDate: input.endDate, periodType: period });
        else if (plan) await revisePlan(db,plan,input);
        else await createIncomePlan(db, input);
        saved(target ? 'Income target saved.' : 'Plan saved. Account balances are unchanged.');
      } catch (cause) {
        warn(cause instanceof Error ? cause.message : 'Could not save. Please try again.');
      } finally { block(false); }
    });
  }

  const one = !target && form.cycle === 'One time';
  const irregular = !target && form.cycle === 'irregular';
  function field(key: 'name' | 'amount' | 'description' | 'start' | 'end', label: string, placeholder: string) {
    return <View style={ui.group}>
      <Text style={ui.body}>{label}</Text>
      <GlassInput accessibilityLabel={label} placeholder={placeholder} value={form[key]} editable={!busy}
        multiline={key === 'description'} keyboardType={key === 'amount' ? 'decimal-pad' : 'default'}
        onChangeText={value => set(old => ({ ...old, [key]: value }))} />
    </View>;
  }

  const label = command ?? (target ? 'Save income target' : plan ? 'Save changes' : 'Save plan');
  return <Sheet title={command ? command + ' plan?' : editing && plan ? 'Edit plan' : mode.action}
    busy={busy} close={() => { if (!lock.current) close(); }}
    footer={editing || command ? <View style={ui.group}>
      {!!error && <Text accessibilityRole="alert" style={ui.error}>{error}</Text>}
      <Action label={busy ? 'Saving…' : label} disabled={busy} onPress={save} />
    </View> : undefined}>
    {command && plan ? <>
      <Text style={ui.heading}>{plan.name}</Text>
      <Text style={ui.body}>{command === 'Restore' ? 'Restore as inactive. Activate separately to include this plan in forecasts.' :
        command === 'Activate' ? 'Resume estimates from today?' :
          'Stop estimates from today? Earlier dates and recorded income stay unchanged.'}</Text>
    </> : editing ? <>
      {field('name', target ? 'Target name' : 'Source name', target ? 'Monthly goal' : 'Salary or client name')}
      {field('amount', target ? 'Target amount (₹)' : 'Expected amount (₹)', '0.00')}
      {target ? <>
        <Text style={ui.body}>Target period</Text>
        <GlassGroup style={ui.row}>{periods.map(p => <GlassChoice key={p} label={p} capitalize selected={period === p}
          onPress={() => choose(p)} />)}</GlassGroup>
      </> : <>
        <Text style={ui.body}>Frequency</Text>
        <GlassGroup style={ui.row}>{cycles.map(cycle => <GlassChoice key={cycle} label={cycle} selected={form.cycle === cycle}
          capitalize onPress={() => set({ ...form, cycle })} />)}</GlassGroup>
        <Text style={ui.meta}>{irregular ? 'Irregular amounts are for reference only and excluded from forecasts.' :
          'Enter the estimate per occurrence. This creates no transaction.'}</Text>
      </>}
      {field('start', target || irregular ? 'Start date' : one ? 'Expected date' : 'First expected date', 'YYYY-MM-DD')}
      {!one && field('end', target && period === 'custom' ? 'End date' : 'End date (optional)', 'YYYY-MM-DD')}
      {!target && <>
        <Text style={ui.body}>Source type</Text>
        <GlassGroup style={ui.row}>{sources.map(source => <GlassChoice key={source} label={source} capitalize
          selected={form.source === source} onPress={() => set({ ...form, source })} />)}</GlassGroup>
        {field('description', 'Description / notes', 'Optional')}
      </>}
      {plan && <Text style={ui.meta}>Schedule changes take effect today. Recorded transactions stay unchanged.</Text>}
    </> : plan && <>
      <Text style={ui.heading}>{plan.name}</Text>
      <Text style={ui.name}>{money(plan.expected_amount_paise)} · {frequency(plan)}</Text>
      <Text style={ui.body}>{plan.income_type} · {status(plan, today)}</Text>
      <Text style={ui.meta}>{plan.start_date}{one ? '' : ' – ' + (plan.end_date ?? 'ongoing')}</Text>
      {!!plan.description && <Text style={ui.body}>{plan.description}</Text>}
      <ReceiptPanel plan={plan} from={from} to={to}/>
      {archived(plan) ? <Action label="Restore plan" onPress={() => confirm('Restore')} /> : <>
        <Action label="Edit plan" onPress={() => edit(true)} />
        <Action light label={plan.is_active ? 'Deactivate plan' : 'Activate plan'}
          onPress={() => confirm(plan.is_active ? 'Deactivate' : 'Activate')} />
        {!!plan.is_active&&<Action light label="Complete plan" onPress={()=>confirm('Complete')}/>}
        <Action light label="Archive plan"  onPress={() => confirm('Archive')} />
      </>}
    </>}
  </Sheet>;
}

function ReceiptPanel({plan,from,to}:{plan:IncomePlan;from:string;to:string}){
  const db=useSQLiteContext();
  const [picked,pick]=useState<Receipt>();
  const [error,warn]=useState('');
  const lock=useRef(false);
  const {data,failed,refresh}=useAccountRead(useCallback(async()=>{
    const dates=(await forecastPeriods(db,[plan])).filter(p=>p.id===plan.id).flatMap(p=>
      occurrenceDates(p,from,to).map(date=>({date,amount:p.expected_amount_paise})));
    return {dates,...await receipts(db,plan.id,from,to)};
  },[db,plan,from,to]));
  if(failed)return <Action light label="Retry plan details" onPress={refresh}/>;
  if(!data)return <Text style={ui.meta}>Loading dates…</Text>;
  return <>
    <Text style={ui.name}>Estimates · {from} – {to}</Text>
    <Pages items={data.dates} empty="No estimates in this period."
      render={r=><Text key={r.date} style={ui.body}>{r.date} · {money(r.amount)}</Text>}/>
    <Text style={ui.heading}>Linked income · {money(data.total)}</Text>
    <Text style={ui.meta}>By receipt date. Link one or more new ordinary income entries. Each belongs to one plan. Linking never changes your balance.</Text>
    {!!error&&<Text style={ui.error}>{error}</Text>}
    {picked?<View style={ui.group}>
      <Text style={ui.body}>{picked.description} · {money(picked.amount_paise)} · {picked.day}</Text>
      <Action label={picked.plan?'Confirm unlink':'Confirm genuine income'} onPress={()=>void submitOnce(lock,async()=>{
        try{await linkReceipt(db,plan.id,picked,!!picked.plan);warn('');refresh();}
        catch{warn('Could not change this link. Refresh the plan.');}finally{pick(undefined);}
      })}/>
      <Action light label="Cancel" onPress={()=>pick(undefined)}/>
    </View>:<Pages items={data.rows.filter(r=>r.plan||(!archived(plan)&&r.day>=plan.start_date))}
      empty="No eligible receipts in this period." render={r=><View key={r.id} style={ui.group}>
        <Text style={ui.body}>{r.description} · {money(r.amount_paise)}</Text>
        <Text style={ui.meta}>{r.day} · {r.account}</Text>
        <Action light label={r.plan?'Unlink receipt':'Link receipt'} onPress={()=>pick(r)}/>
      </View>}/>}
  </>;
}
