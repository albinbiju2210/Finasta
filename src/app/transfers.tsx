import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { getActiveAccounts, type ActiveAccountOption } from '@/core/account-management';
import {
  createAccountTransfer,
  getAccountTransfers,
  replaceAccountTransfer,
  voidAccountTransfer,
  type AccountTransfer,
} from '@/core/account-transfers';
import { parseRupeesToPaise } from '@/core/money';

const GREEN = '#236B4C';
const NAVY = '#172D40';
const MUTED = '#78847F';
const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const formatRupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function TransfersScreen() {
  const database = useSQLiteContext();
  const savingRef = useRef(false);
  const [accounts, setAccounts] = useState<ActiveAccountOption[]>([]);
  const [transfers, setTransfers] = useState<AccountTransfer[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [sourceId, setSourceId] = useState('');
  const [destinationId, setDestinationId] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today());
  const [description, setDescription] = useState('');
  const [notes, setNotes] = useState('');
  const [editing, setEditing] = useState<AccountTransfer | null>(null);
  const [confirmingVoid, setConfirmingVoid] = useState<AccountTransfer | null>(null);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    try {
      const [accountRows, transferRows] = await Promise.all([
        getActiveAccounts(database),
        getAccountTransfers(database),
      ]);
      setAccounts(accountRows.filter((account) => account.type !== 'credit'));
      setTransfers(transferRows);
      setSourceId((current) => current || accountRows.find((account) => account.type !== 'credit')?.id || '');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not load transfers.');
    } finally {
      setLoading(false);
    }
  }, [database]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const resetForm = () => {
    setEditing(null);
    setAmount('');
    setDate(today());
    setDescription('');
    setNotes('');
    setDestinationId('');
    setMessage('');
  };

  const startEdit = (transfer: AccountTransfer) => {
    setEditing(transfer);
    setSourceId(transfer.source_account_id);
    setDestinationId(transfer.destination_account_id);
    setAmount((transfer.amount_paise / 100).toFixed(2));
    setDate(transfer.occurred_at.slice(0, 10));
    setDescription(transfer.description);
    setNotes(transfer.notes ?? '');
    setMessage('Editing creates a correction and preserves this transfer in history.');
  };

  const save = async () => {
    if (savingRef.current) return;
    if (!/^\d+(?:\.\d{1,2})?$/.test(amount.trim())) return setMessage('Enter a positive amount with up to two decimal places.');
    const amountPaise = parseRupeesToPaise(amount);
    if (amountPaise === null || amountPaise <= 0) return setMessage('Enter a positive amount with up to two decimal places.');
    savingRef.current = true;
    setSaving(true);
    setMessage('');
    try {
      const input = { sourceAccountId: sourceId, destinationAccountId: destinationId, amountPaise, occurredAt: date, description, notes };
      if (editing) await replaceAccountTransfer(database, editing.id, input);
      else await createAccountTransfer(database, input);
      resetForm();
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not save this transfer.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const confirmVoid = async () => {
    if (!confirmingVoid) return;
    try {
      await voidAccountTransfer(database, confirmingVoid.id);
      setConfirmingVoid(null);
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not void this transfer.');
      setConfirmingVoid(null);
    }
  };

  const chooseAccount = (account: ActiveAccountOption, isSource: boolean) => {
    if (isSource) {
      setSourceId(account.id);
      if (destinationId === account.id) setDestinationId('');
    } else {
      setDestinationId(account.id);
      if (sourceId === account.id) setSourceId('');
    }
  };

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.brand}>FINASTA</Text>
        <Text style={styles.title}>Transfers</Text>
        <Text style={styles.subtitle}>Move money between your accounts. Transfers do not count as income or spending.</Text>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>{editing ? 'Correct transfer' : 'New transfer'}</Text>
          <Text style={styles.label}>From</Text>
          <View style={styles.choices}>{accounts.map((account) => <Choice key={`from-${account.id}`} label={account.name} selected={sourceId === account.id} disabled={destinationId === account.id} onPress={() => chooseAccount(account, true)} />)}</View>
          <Text style={styles.label}>To</Text>
          <View style={styles.choices}>{accounts.map((account) => <Choice key={`to-${account.id}`} label={account.name} selected={destinationId === account.id} disabled={sourceId === account.id} onPress={() => chooseAccount(account, false)} />)}</View>
          <Text style={styles.label}>Amount (₹)</Text>
          <TextInput value={amount} onChangeText={setAmount} placeholder="0.00" keyboardType="decimal-pad" style={styles.input} />
          <Text style={styles.label}>Date (YYYY-MM-DD)</Text>
          <TextInput value={date} onChangeText={setDate} placeholder="2026-01-31" keyboardType="numbers-and-punctuation" style={styles.input} />
          <Text style={styles.label}>Description</Text>
          <TextInput value={description} onChangeText={setDescription} placeholder="e.g. Monthly savings transfer" style={styles.input} />
          <Text style={styles.label}>Notes (optional)</Text>
          <TextInput value={notes} onChangeText={setNotes} placeholder="Add a note" style={styles.input} />
          {message ? <Text style={styles.message}>{message}</Text> : null}
          <Pressable onPress={() => void save()} disabled={saving} style={[styles.primaryButton, saving && styles.disabled]}><Text style={styles.primaryText}>{saving ? 'Saving…' : editing ? 'Save correction' : 'Record transfer'}</Text></Pressable>
          {editing ? <Pressable onPress={resetForm} style={styles.cancelButton}><Text style={styles.cancelText}>Cancel correction</Text></Pressable> : null}
        </View>

        <View style={styles.historyHeader}><Text style={styles.sectionTitle}>Transfer history</Text><Text style={styles.count}>{transfers.length}</Text></View>
        {loading ? <ActivityIndicator color={GREEN} /> : transfers.length === 0 ? <View style={styles.empty}><Text style={styles.emptyTitle}>No transfers yet</Text><Text style={styles.subtitle}>Transfers between your accounts will appear here.</Text></View> : transfers.map((transfer) => (
          <View key={transfer.id} style={[styles.transferCard, transfer.status === 'voided' && styles.voidedCard]}>
            <View style={styles.transferTop}><Text style={styles.transferAmount}>{formatRupees(transfer.amount_paise)}</Text><Text style={[styles.status, transfer.status === 'voided' && styles.voidedStatus]}>{transfer.status === 'posted' ? 'Posted' : 'Voided'}</Text></View>
            <Text style={styles.transferRoute}>{transfer.source_account_name}  →  {transfer.destination_account_name}</Text>
            <Text style={styles.transferMeta}>{transfer.occurred_at.slice(0, 10)} · {transfer.description}</Text>
            {transfer.notes ? <Text style={styles.transferMeta}>{transfer.notes}</Text> : null}
            {transfer.status === 'posted' ? <View style={styles.actions}><Pressable onPress={() => startEdit(transfer)}><Text style={styles.actionText}>Correct</Text></Pressable><Pressable onPress={() => setConfirmingVoid(transfer)}><Text style={styles.dangerText}>Void</Text></Pressable></View> : null}
            {transfer.supersedes_transfer_id ? <Text style={styles.transferMeta}>Correction of an earlier transfer</Text> : null}
          </View>
        ))}
      </ScrollView>
      <Modal visible={confirmingVoid !== null} transparent animationType="fade" onRequestClose={() => setConfirmingVoid(null)}>
        <View style={styles.backdrop}><View style={styles.confirmCard}><Text style={styles.sectionTitle}>Void this transfer?</Text><Text style={styles.subtitle}>The record will remain in history, and the amount will be returned to the source and removed from the destination balance.</Text><View style={styles.confirmActions}><Pressable onPress={() => setConfirmingVoid(null)} style={styles.cancelButton}><Text style={styles.cancelText}>Keep transfer</Text></Pressable><Pressable onPress={() => void confirmVoid()} style={styles.dangerButton}><Text style={styles.primaryText}>Void transfer</Text></Pressable></View></View></View>
      </Modal>
    </View>
  );
}

function Choice({ label, selected, disabled, onPress }: { label: string; selected: boolean; disabled: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected, disabled }} disabled={disabled} onPress={onPress} style={[styles.choice, selected && styles.choiceSelected, disabled && styles.choiceDisabled]}><Text style={[styles.choiceText, selected && styles.choiceTextSelected]}>{label}</Text></Pressable>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F5F2EA' },
  content: { padding: 24, paddingBottom: 48, width: '100%', maxWidth: 760, alignSelf: 'center' },
  brand: { color: GREEN, fontSize: 12, fontWeight: '800', letterSpacing: 3, marginBottom: 8 },
  title: { color: NAVY, fontSize: 30, fontWeight: '700' },
  subtitle: { color: MUTED, fontSize: 14, lineHeight: 21, marginTop: 6 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 20, padding: 20, marginTop: 24 },
  sectionTitle: { color: NAVY, fontSize: 19, fontWeight: '700' },
  label: { color: NAVY, fontSize: 13, fontWeight: '600', marginTop: 17, marginBottom: 8 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { borderWidth: 1, borderColor: '#E8E4DA', borderRadius: 12, paddingHorizontal: 13, paddingVertical: 10 },
  choiceSelected: { backgroundColor: '#EAEFE9', borderColor: GREEN },
  choiceDisabled: { opacity: 0.35 },
  choiceText: { color: MUTED, fontWeight: '600', fontSize: 13 },
  choiceTextSelected: { color: GREEN },
  input: { backgroundColor: '#FAFAF8', borderWidth: 1, borderColor: '#E8E4DA', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, color: NAVY, fontSize: 15 },
  message: { color: MUTED, lineHeight: 19, marginTop: 13 },
  primaryButton: { backgroundColor: GREEN, borderRadius: 13, padding: 15, alignItems: 'center', marginTop: 20 },
  disabled: { opacity: 0.6 },
  primaryText: { color: '#FFFFFF', fontWeight: '700' },
  cancelButton: { padding: 13, alignItems: 'center' },
  cancelText: { color: MUTED, fontWeight: '700' },
  historyHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 30, marginBottom: 12 },
  count: { color: MUTED },
  empty: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 20 },
  emptyTitle: { color: NAVY, fontSize: 16, fontWeight: '700' },
  transferCard: { backgroundColor: '#FFFFFF', borderRadius: 16, padding: 17, marginBottom: 10 },
  voidedCard: { opacity: 0.7 },
  transferTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  transferAmount: { color: NAVY, fontSize: 18, fontWeight: '700' },
  status: { color: GREEN, fontSize: 12, fontWeight: '700' },
  voidedStatus: { color: MUTED },
  transferRoute: { color: NAVY, fontWeight: '600', marginTop: 9 },
  transferMeta: { color: MUTED, fontSize: 12, lineHeight: 18, marginTop: 6 },
  actions: { flexDirection: 'row', gap: 20, marginTop: 12 },
  actionText: { color: GREEN, fontWeight: '700' },
  dangerText: { color: '#C65B55', fontWeight: '700' },
  backdrop: { flex: 1, backgroundColor: 'rgba(15,30,35,0.48)', justifyContent: 'center', padding: 24 },
  confirmCard: { backgroundColor: '#FFFFFF', borderRadius: 20, padding: 22 },
  confirmActions: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', marginTop: 16 },
  dangerButton: { backgroundColor: '#C65B55', borderRadius: 12, paddingHorizontal: 15, paddingVertical: 12 },
});
