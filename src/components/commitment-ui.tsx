import { useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { palette as c, glass } from '@/constants/theme';
import { Action, ui } from './account-ui';
import { GlassCard, GlassInput } from './glass';
import type { Commitment } from './commitment-model';

export function Pair({ label, value }: { label: string; value: string }) {
  return <View style={[ui.row, ui.between]}>
    <Text style={ui.body}>{label}</Text>
    <Text style={ui.name}>{value}</Text>
  </View>;
}

export function Tag({ item }: { item: Commitment }) {
  return <Text style={[ui.meta, ui.badge, item.status === 'Overdue' ? styles.late :
    item.completed ? styles.done : item.status === 'Due today' && styles.today]}>{item.status}</Text>;
}

export function Progress({ item }: { item: Commitment }) {
  if (item.progress === null || !item.loan) return null;
  return <View style={ui.group}>
    <Text style={ui.meta}>{item.paidCount} of {item.total_installments} installments covered</Text>
    <View style={glass.track} accessibilityRole="progressbar" accessibilityLabel="Installments covered"
      accessibilityValue={{ min: 0, now: item.paidCount ?? 0, max: item.total_installments ?? 0 }}>
      <View style={[styles.fill, { width: `${item.progress * 100}%` }]} />
    </View>
  </View>;
}

export function Field({ label, value, change, hint, numeric, multiline }: {
  label: string; value: string; change: (text: string) => void; hint: string; numeric?: boolean; multiline?: boolean;
}) {
  return <View style={ui.group}>
    <Text style={ui.name}>{label}</Text>
    <GlassInput accessibilityLabel={label} placeholder={hint} multiline={multiline} value={value} onChangeText={change}
      keyboardType={numeric ? 'decimal-pad' : 'default'} />
  </View>;
}

export function Loading({ failed, refresh }: { failed: boolean; refresh: () => void }) {
  return <GlassCard style={ui.center}>{failed ? <>
    <Text accessibilityRole="alert" style={ui.error}>Unable to load commitment information.</Text>
    <Action label="Try again" onPress={refresh} />
  </> : <ActivityIndicator accessibilityLabel="Loading commitments" color={c.text} />}</GlassCard>;
}

export function useSubmission() {
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(work: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setError('');
    setBusy(true);
    try { await work(); }
    catch (err) {
      setError(err instanceof Error && !/sqlite|native|database/i.test(err.message)
        ? err.message : 'Unable to save. Reload and try again.');
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  return { busy, error, submit, clear: () => setError(''), locked };
}

const styles = StyleSheet.create({
  late: { color: c.danger, backgroundColor: c.dangerMuted },
  done: { color: c.success, backgroundColor: c.successMuted },
  today: { color: c.warning, fontWeight: '700' },
  fill: { height: '100%', borderRadius: 8, backgroundColor: c.success },
});
