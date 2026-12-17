import { useSubmission } from '@/components/submission';
import { PageHeader, pageScrollProps } from '@/components/page-header';
import { Lens } from '@/components/liquid';
import { palette as c, glass, type as typography } from '@/constants/theme';
import { GlassScreen, GlassInput, GlassChoice } from '@/components/glass';
import { Action, money as formatRupees } from '@/components/account-ui';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  TextInput,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { getActiveAccounts, type ActiveAccountOption } from '@/core/account-management';
import {
  getAccountTransfers,
  replaceAccountTransfer,
  voidAccountTransfer,
  type AccountTransfer,
} from '@/core/account-transfers';
import { amountInput } from '@/components/transaction-model';
import { parseRupeesToPaise } from '@/core/money';

import { keyboardVisibility } from '@/components/keyboard-visibility';

const LINK = c.accent;
const NAVY = c.text;
const MUTED = c.textSecondary;
const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};


export default function TransfersScreen() {
  const { from } = useLocalSearchParams<{ from?: string }>();
  const database = useSQLiteContext();
  const savingRef = useRef(false);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const offset = useRef(0);
  const [overlap, setOverlap] = useState(0);
  const reveal = useCallback(() => {
    requestAnimationFrame(() => {
      const field = TextInput.State.currentlyFocusedInput();
      const keyboard = Keyboard.metrics();
      if (!field || !keyboard) return;
      scroll.current?.measureInWindow((_, top, _width, height) => {
        field.measureInWindow((_x, y, _w, h) => {
          if (!scroll.current || !Keyboard.isVisible() || field !== TextInput.State.currentlyFocusedInput()) return;
          const target = keyboardVisibility(top, height, keyboard.screenY, y, h, offset.current);
          setOverlap(target.overlap);
          if (target.y !== offset.current) scroll.current.scrollTo({ y: target.y, animated: false });
        });
      });
    });
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const shown = Keyboard.addListener('keyboardDidShow', reveal);
    const hidden = Keyboard.addListener('keyboardDidHide', () => setOverlap(0));
    return () => { shown.remove(); hidden.remove(); };
  }, [reveal]);
  const android = Platform.OS === 'android';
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
      const eligible = accountRows.filter(account => account.type !== 'credit');
      setAccounts(eligible);
      setTransfers(transferRows);
      setSourceId((current) => eligible.find(account => account.id === (current || from))?.id ?? (from ? '' : eligible[0]?.id ?? ''));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not load transfers.');
    } finally {
      setLoading(false);
    }
  }, [database, from]);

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

  const submission = useSubmission('transfer', () => { resetForm(); void load(); });
  const startEdit = (transfer: AccountTransfer) => {
    setEditing(transfer);
    setSourceId(transfer.source_account_id);
    setDestinationId(transfer.destination_account_id);
    setAmount(amountInput(transfer.amount_paise));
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
      else return await submission.submit({kind:'transfer',input});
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
    <GlassScreen>
      <ScrollView {...pageScrollProps} ref={scroll}
        onLayout={android ? reveal : undefined}
        onScroll={android ? event => { offset.current = event.nativeEvent.contentOffset.y; } : undefined}
        scrollEventThrottle={android ? 16 : undefined}
        contentContainerStyle={[styles.content, overlap > 0 && { paddingBottom: styles.content.paddingBottom + overlap }]}
        keyboardShouldPersistTaps="handled">
        <PageHeader leading={<Text accessibilityRole="header" style={styles.title}>Transfers</Text>}>
          <Action light label="‹ Back" onPress={() => router.canGoBack() ? router.back() : router.replace('/accounts')} />
        </PageHeader>
        <Text style={styles.subtitle}>Move money between your accounts. Transfers do not count as income or spending. Pay a card from its details in Accounts. Do not enter them as expenses.</Text>

        <View style={styles.card}>
          <Lens layer="trend" />
          {!editing && !!submission.error && <Text accessibilityRole="alert" style={styles.message}>{submission.error}</Text>}
          {!editing && submission.review ? submission.review : <>
          <Text style={styles.sectionTitle}>{editing ? 'Correct transfer' : 'New transfer'}</Text>
          {!loading && accounts.length < 2 && <Text style={styles.subtitle}>Transfers require two active cash, bank or wallet accounts.</Text>}
          <Text style={styles.label}>From</Text>
          <View style={styles.choices}>{accounts.map((account) => <GlassChoice key={`from-${account.id}`} label={account.name} selected={sourceId === account.id} disabled={destinationId === account.id} onPress={() => chooseAccount(account, true)} />)}</View>
          <Text style={styles.label}>To</Text>
          <View style={styles.choices}>{accounts.map((account) => <GlassChoice key={`to-${account.id}`} label={account.name} selected={destinationId === account.id} disabled={sourceId === account.id} onPress={() => chooseAccount(account, false)} />)}</View>
          <Text style={styles.label}>Amount (₹)</Text>
          <GlassInput onFocus={android ? reveal : undefined} value={amount} onChangeText={setAmount} placeholder="0.00" keyboardType="decimal-pad" style={styles.input} />
          <Text style={styles.label}>Date (YYYY-MM-DD)</Text>
          <GlassInput onFocus={android ? reveal : undefined} value={date} onChangeText={setDate} placeholder="2026-01-31" keyboardType="numbers-and-punctuation" style={styles.input} />
          <Text style={styles.label}>Description</Text>
          <GlassInput onFocus={android ? reveal : undefined} value={description} onChangeText={setDescription} placeholder="e.g. Monthly savings transfer" style={styles.input} />
          <Text style={styles.label}>Notes (optional)</Text>
          <GlassInput onFocus={android ? reveal : undefined} value={notes} onChangeText={setNotes} placeholder="Add a note" style={styles.input} />
          {message ? <Text style={styles.message}>{message}</Text> : null}
          <Pressable accessibilityRole="button" onPress={() => void save()} disabled={saving || submission.busy || accounts.length < 2} style={[styles.primaryButton, (saving || accounts.length < 2) && styles.disabled]}><Text style={styles.primaryText}>{saving ? 'Saving…' : editing ? 'Save correction' : 'Record transfer'}</Text></Pressable>
          {editing ? <Pressable accessibilityRole="button" onPress={resetForm} style={styles.cancelButton}><Text style={styles.cancelText}>Cancel correction</Text></Pressable> : null}
          </>}
        </View>

        <PageHeader style={styles.historyHeader} leading={<Text style={styles.sectionTitle}>Transfer history</Text>}>
          <Text style={styles.count}>{transfers.length}</Text>
        </PageHeader>
        {loading ? <ActivityIndicator color={LINK} /> : transfers.length === 0 ? <View style={styles.empty}><Lens layer="row" /><Text style={styles.emptyTitle}>No transfers yet</Text><Text style={styles.subtitle}>Transfers between your accounts will appear here.</Text></View> : transfers.map((transfer) => (
          <View key={transfer.id} style={[styles.transferCard, transfer.status === 'voided' && styles.voidedCard]}>
            <Lens layer="row" />
            <View style={styles.transferTop}><Text style={styles.transferAmount}>{formatRupees(transfer.amount_paise)}</Text><Text style={[styles.status, transfer.status === 'voided' && styles.voidedStatus]}>{transfer.status === 'posted' ? 'Posted' : 'Voided'}</Text></View>
            <Text style={styles.transferRoute}>{transfer.source_account_name}  →  {transfer.destination_account_name}</Text>
            <Text style={styles.transferMeta}>{transfer.occurred_at.slice(0, 10)} · {transfer.description}</Text>
            {transfer.notes ? <Text style={styles.transferMeta}>{transfer.notes}</Text> : null}
            {transfer.status === 'posted' ? <View style={styles.actions}><Pressable accessibilityRole="button" onPress={() => startEdit(transfer)}><Text style={styles.actionText}>Correct</Text></Pressable><Pressable accessibilityRole="button" onPress={() => setConfirmingVoid(transfer)}><Text style={styles.dangerText}>Void</Text></Pressable></View> : null}
            {transfer.supersedes_transfer_id ? <Text style={styles.transferMeta}>Correction of an earlier transfer</Text> : null}
          </View>
        ))}
      </ScrollView>
      <Modal visible={confirmingVoid !== null} transparent animationType="fade" onRequestClose={() => setConfirmingVoid(null)}>
        <View style={styles.backdrop}><View style={styles.confirmCard}><Text style={styles.sectionTitle}>Void this transfer?</Text><Text style={styles.subtitle}>The record will remain in history, and the amount will be returned to the source and removed from the destination balance.</Text><View style={styles.confirmActions}><Pressable accessibilityRole="button" onPress={() => setConfirmingVoid(null)} style={styles.cancelButton}><Text style={styles.cancelText}>Keep transfer</Text></Pressable><Pressable accessibilityRole="button" onPress={() => void confirmVoid()} style={styles.dangerButton}><Text style={styles.primaryText}>Void transfer</Text></Pressable></View></View></View>
      </Modal>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  content: { ...glass.content, paddingBottom: 48 },
  brand: { color: LINK, fontSize: 12, fontWeight: '600', letterSpacing: 3, marginBottom: 8 },
  title: typography.title,
  subtitle: { color: MUTED, fontSize: 14, lineHeight: 21, marginTop: 6 },
  card: { ...glass.panel, padding: 20, marginTop: 24 },
  sectionTitle: { color: NAVY, fontSize: 19, fontWeight: '700' },
  label: { color: NAVY, fontSize: 13, fontWeight: '600', marginTop: 17, marginBottom: 8 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  input: { ...glass.input },
  message: { color: MUTED, lineHeight: 19, marginTop: 13 },
  primaryButton: { ...glass.button, padding: 15, alignItems: 'center', marginTop: 20 },
  disabled: { opacity: 0.6 },
  primaryText: { color: c.primaryForeground, fontWeight: '700' },
  cancelButton: { padding: 13, alignItems: 'center' },
  cancelText: { color: MUTED, fontWeight: '700' },
  historyHeader: { marginTop: 30, marginBottom: 12 },
  count: { color: MUTED },
  empty: { ...glass.card, padding: 20 },
  emptyTitle: { color: NAVY, fontSize: 16, fontWeight: '700' },
  transferCard: { ...glass.card, padding: 17, marginBottom: 10 },
  voidedCard: { opacity: 0.7 },
  transferTop: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center' },
  transferAmount: { fontVariant: ['tabular-nums'], color: NAVY, fontSize: 18, fontWeight: '700' },
  status: { color: LINK, fontSize: 12, fontWeight: '700' },
  voidedStatus: { color: MUTED },
  transferRoute: { color: NAVY, fontWeight: '600', marginTop: 9 },
  transferMeta: { color: MUTED, fontSize: 12, lineHeight: 18, marginTop: 6 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 20, marginTop: 12 },
  actionText: { paddingVertical: 14, color: LINK, fontWeight: '700' },
  dangerText: { paddingVertical: 14, color: c.danger, fontWeight: '700' },
  backdrop: { flex: 1, backgroundColor: c.scrim, justifyContent: 'center', padding: 24 },
  confirmCard: { ...glass.sheet, maxWidth: 480, width: '100%', alignSelf: 'center', borderRadius: 20, padding: 22 },
  confirmActions: { gap: 10, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center', marginTop: 16 },
  dangerButton: { backgroundColor: c.danger, borderRadius: 12, paddingHorizontal: 15, paddingVertical: 12 },
});
