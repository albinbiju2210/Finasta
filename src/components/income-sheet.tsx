import { GlassGroup } from '@/components/glass-motion';
import { useRef, useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { archivePlan, archived, createIncomePlan, setIncomePlanActive, updateIncomePlan, type IncomePlan } from '@/core/income-plans';
import { createIncomeTarget, occurrenceDates } from '@/core/income-reporting';
import { Action, money, ui } from './account-ui';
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
type Command = 'Activate' | 'Deactivate' | 'Archive' | 'Restore';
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
          if (command === 'Archive' || command === 'Restore') await archivePlan(db, plan, command === 'Archive');
          else await setIncomePlanActive(db, plan.id, command === 'Activate');
          saved(command === 'Restore' ? 'Restored to inactive plans.' : 'Plan ' + command.toLowerCase() + 'd.');
          return;
        }
        const input = prepare(form);
        if (target) await createIncomeTarget(db, { name: input.name, targetAmountPaise: input.expectedAmountPaise,
          startDate: input.startDate, endDate: input.endDate, periodType: period });
        else if (plan) await updateIncomePlan(db, plan.id, input);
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
        command === 'Activate' ? 'Include this schedule in current and historical estimates?' :
          'Exclude this schedule from current and historical estimates? Recorded income stays unchanged.'}</Text>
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
      {plan && <Text style={ui.meta}>Changes also affect past estimates. Recorded transactions stay unchanged.</Text>}
    </> : plan && <>
      <Text style={ui.heading}>{plan.name}</Text>
      <Text style={ui.name}>{money(plan.expected_amount_paise)} · {frequency(plan)}</Text>
      <Text style={ui.body}>{plan.income_type} · {status(plan, today)}</Text>
      <Text style={ui.meta}>{plan.start_date}{one ? '' : ' – ' + (plan.end_date ?? 'ongoing')}</Text>
      {!!plan.description && <Text style={ui.body}>{plan.description}</Text>}
      <Text style={ui.name}>Estimated dates</Text>
      <Text style={ui.meta}>{from} – {to} · Receipts cannot be verified per plan.</Text>
      <Pages items={plan.is_active ? occurrenceDates(plan, from, to) : []}
        empty={irregular ? 'Irregular income has no forecast.' : 'No estimates in this period.'}
        render={date => <Text key={date} style={ui.body}>{date} · {money(plan.expected_amount_paise)}</Text>} />
      {archived(plan) ? <Action label="Restore plan" onPress={() => confirm('Restore')} /> : <>
        <Action label="Edit plan" onPress={() => edit(true)} />
        <Action light label={plan.is_active ? 'Deactivate plan' : 'Activate plan'}
          onPress={() => confirm(plan.is_active ? 'Deactivate' : 'Activate')} />
        <Action light label="Archive plan" onPress={() => confirm('Archive')} />
      </>}
    </>}
  </Sheet>;
}
