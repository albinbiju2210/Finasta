import { PageHeader, sheetInsets } from '@/components/page-header';
import { palette as c, glass } from '@/constants/theme';
import { GlassInput } from '@/components/glass';
import { useSQLiteContext } from 'expo-sqlite';
import { useRef, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  createBudget, getBudgetPeriodEnd, isValidBudgetDate, setBudgetArchived, updateBudgetDefinition,
  type BudgetPeriodType, type BudgetRolloverMode,
} from '@/core/budget-workflows';
import { Action, money, ui } from './account-ui';
import { amountInput, localDay } from './transaction-model';
import { Chip } from './transaction-sheet';
import { budgetAmount, modes, removeAllocation, room, saveAllocation, type Definition, type Plan } from './budget-model';

export function Sheet({ title, children, close, footer, busy }: {
  title: string; children: ReactNode; close: () => void; footer?: ReactNode; busy?: boolean;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal transparent animationType="fade" onRequestClose={close}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined}
        style={[s.overlay, sheetInsets(insets)]}>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={close} />
        <View style={s.sheet} accessibilityViewIsModal>
          <PageHeader style={s.header} leading={<Text accessibilityRole="header" style={ui.heading}>{title}</Text>}>
            <Action label={footer ? 'Cancel' : 'Close'} light disabled={busy} onPress={close} />
          </PageHeader>
          <ScrollView keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" contentContainerStyle={s.body}>{children}</ScrollView>
          {footer && <View style={s.footer}>{footer}</View>}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Field({ label, value, change, numeric, hint }: {
  label: string; value: string; change: (v: string) => void; numeric?: boolean; hint: string;
}) {
  return (
    <View style={ui.group}>
      <Text style={ui.name}>{label}</Text>
      <GlassInput accessibilityLabel={label} style={s.input} value={value} onChangeText={change}
        keyboardType={numeric ? 'decimal-pad' : 'default'} placeholder={hint} placeholderTextColor={c.muted} />
    </View>
  );
}

export type Task = { kind: 'create' } | { kind: 'edit' | 'archive'; plan: Plan } |
  { kind: 'allocate' | 'remove'; plan: Plan; periodId: string; item?: Definition };

export function BudgetSheet({ task, close, saved }: {
  task: Task; close: () => void; saved: (message: string, id: string) => void;
}) {
  const db = useSQLiteContext();
  const plan = 'plan' in task ? task.plan : undefined;
  const budget = plan?.budget;
  const item = 'item' in task ? task.item : undefined;
  const allocating = task.kind === 'allocate';
  const initial = allocating ? item?.limit_paise : plan?.overall?.limit_paise;
  const [name, setName] = useState(budget?.name ?? '');
  const [amount, setAmount] = useState(initial === undefined ? '' : amountInput(initial));
  const [start, setStart] = useState(localDay);
  const [end, setEnd] = useState('');
  const [repeat, setRepeat] = useState(false);
  const [period, setPeriod] = useState<BudgetPeriodType>('monthly');
  const [mode, setMode] = useState<BudgetRolloverMode>(budget?.rollover_mode ?? 'none');
  const [category, setCategory] = useState(item?.category_id ?? '');
  const [review, setReview] = useState(task.kind === 'archive' || task.kind === 'remove');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const cancel = () => { if (!lock.current) close(); };
  const available = plan?.overall ? room(plan.children, plan.overall.limit_paise, item?.id) : 0;
  const value = budgetAmount(amount);
  const selected = plan?.categories.find(c => c.id === category);
  const periodEnd = isValidBudgetDate(start) && (period !== 'custom' || (isValidBudgetDate(end) && end >= start))
    ? getBudgetPeriodEnd(period, start, end) : '';
  const archiveLabel = budget?.is_active ? 'Archive' : 'Unarchive';
  const title = task.kind === 'archive' ? archiveLabel + ' budget?' : task.kind === 'remove' ? 'Remove allocation?' :
    allocating ? (item ? 'Edit allocation' : 'Add allocation') : budget ? 'Edit budget' : 'Create budget';

  function check() {
    if (allocating && !selected) return 'Choose an expense category.';
    if (!allocating && !name.trim()) return 'Enter a budget name.';
    if (value === null) return 'Enter a non-negative amount with up to two decimal places.';
    if (allocating && value > available) return 'You can allocate up to ' + money(available) + '.';
    if (task.kind === 'create' && !periodEnd) return 'Check the dates. Use YYYY-MM-DD and end on or after the start.';
    if (task.kind === 'edit' && plan?.overall && value < plan.overall.limit_paise - available) {
      return 'Reduce category allocations before lowering the overall limit.';
    }
    return '';
  }

  async function submit() {
    if (lock.current) return;
    setError('');
    if (!review) {
      const issue = check();
      if (issue) return setError(issue);
      setReview(true);
      return;
    }
    lock.current = true;
    setBusy(true);
    try {
      if (task.kind === 'archive') {
        await setBudgetArchived(db, task.plan.budget.id, !!task.plan.budget.is_active);
        saved(budget?.is_active ? 'Budget archived.' : 'Budget restored.', task.plan.budget.id);
      } else if (task.kind === 'remove' && item) {
        await removeAllocation(db, task.plan.budget.id, task.periodId, item.id);
        saved('Allocation removed.', task.plan.budget.id);
      } else if (value !== null && task.kind === 'allocate') {
        await saveAllocation(db, task.plan.budget.id, task.periodId, category, value, item?.id);
        saved('Allocation saved.', task.plan.budget.id);
      } else if (value !== null && task.kind === 'edit') {
        await updateBudgetDefinition(db, { budgetId: task.plan.budget.id, name, totalLimitPaise: value, rolloverMode: mode });
        saved('Budget updated.', task.plan.budget.id);
      } else if (value !== null && task.kind === 'create') {
        const id = await createBudget(db, { name, periodType: period, startDate: start,
          customEndDate: period === 'custom' ? end : undefined, totalLimitPaise: value,
          isRecurring: period !== 'custom' || repeat, rolloverMode: mode });
        saved('Budget created.', id);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save changes. Try again.');
      lock.current = false;
      setBusy(false);
    }
  }

  const confirm = task.kind === 'archive' ? archiveLabel : task.kind === 'remove' ? 'Remove' :
    allocating ? 'Save allocation' : 'Save budget';
  return (
    <Sheet title={title} close={cancel} busy={busy} footer={<>
      {!!error && <Text accessibilityRole="alert" style={ui.error}>{error}</Text>}
      <View style={[ui.row, ui.between]}>
        {review && task.kind !== 'archive' && task.kind !== 'remove' &&
          <Action light label="Back" disabled={busy} onPress={() => { setReview(false); setError(''); }} />}
        <Action destructive={task.kind === 'remove'} label={busy ? 'Saving…' : review ? confirm : 'Review'} disabled={busy} onPress={submit} />
      </View>
    </>}>
      {task.kind === 'archive' ? <>
        <Text style={ui.heading}>{budget?.name}</Text>
        <Text style={ui.body}>{budget?.is_active ? 'Period advancement pauses. Existing periods and spending remain visible.'
          : 'Period advancement resumes and catches up through today using this budget’s rollover policy.'}</Text>
      </> : task.kind === 'remove' ? <>
        <Text style={ui.heading}>{item?.name}</Text>
        <Text style={ui.body}>Remove this category limit and its current rollover from this and future periods? Expenses and closed snapshots stay intact.</Text>
      </> : review ? <>
        <Text style={ui.heading}>{allocating ? selected?.name : name.trim()}</Text>
        <Text style={ui.title}>{money(value)}</Text>
        {task.kind === 'create' ? <>
          <Text style={ui.body}>{period} · {start} – {periodEnd}</Text>
          <Text style={ui.body}>{period === 'custom' && !repeat ? 'One-time' : 'Repeating'} · Rollover · {mode}</Text>
          <Text style={ui.meta}>Add category limits after saving the overall budget.</Text>
        </> : <>
          <Text style={ui.body}>{budget?.name} · {plan?.periods[0]?.period_start} – {plan?.periods[0]?.period_end}</Text>
          {!allocating && <Text style={ui.body}>Rollover · {mode}</Text>}
          <Text style={ui.meta}>Changes apply to the active period and future periods. Closed snapshots stay intact.</Text>
        </>}
      </> : allocating ? <>
        <Text style={ui.body}>Available to allocate · {money(available)} before rollover</Text>
        <Field label="Allocation amount (₹)" hint="0.00" numeric value={amount} change={setAmount} />
        <Text style={ui.name}>Expense category</Text>
        <View style={ui.row}>
          {plan?.categories.map(c => {
            const used = plan.children.some(a => a.category_id === c.id && a.id !== item?.id);
            return <Chip key={c.id} selected={category === c.id} disabled={used}
              label={c.name + (used ? ' · allocated' : '')} onPress={() => setCategory(c.id)} />;
          })}
        </View>
      </> : <>
        <Field label="Budget name" hint="e.g. Household" value={name} change={setName} />
        <Field label="Budget amount (₹)" hint="0.00" numeric value={amount} change={setAmount} />
        {task.kind === 'create' && <>
          <Text style={ui.name}>Budget period</Text>
          <View style={ui.row}>
            {(['daily', 'weekly', 'monthly', 'quarterly', 'yearly', 'custom'] as const).map(p =>
              <Chip key={p} label={p[0].toUpperCase() + p.slice(1)} selected={period === p} onPress={() => setPeriod(p)} />)}
          </View>
          <Field label="Start date" hint="YYYY-MM-DD" value={start} change={setStart} />
          {period === 'custom' && <>
            <Field label="End date" hint="YYYY-MM-DD" value={end} change={setEnd} />
            <View style={ui.row}>
              <Chip label="One-time" selected={!repeat} onPress={() => setRepeat(false)} />
              <Chip label="Repeat" selected={repeat} onPress={() => setRepeat(true)} />
            </View>
          </>}
          {!!periodEnd && <Text style={ui.meta}>First period · {start} – {periodEnd}</Text>}
        </>}
        <Text style={ui.name}>Rollover</Text>
        <View style={ui.row}>
          {(Object.keys(modes) as BudgetRolloverMode[]).map(m =>
            <Chip key={m} label={m[0].toUpperCase() + m.slice(1)} selected={mode === m} onPress={() => setMode(m)} />)}
        </View>
        <Text style={ui.body}>{modes[mode]}</Text>
      </>}
    </Sheet>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: c.scrim },
  sheet: { width: '100%', maxWidth: 520, maxHeight: '100%', ...glass.sheet, overflow: 'hidden' },
  header: { paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderColor: c.border },
  body: { padding: 18, gap: 14 },
  footer: { padding: 14, gap: 8, borderTopWidth: 1, borderColor: c.border },
  input: { ...glass.input },
});
