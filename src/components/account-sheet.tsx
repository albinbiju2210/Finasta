import { PageHeader, sheetInsets } from '@/components/page-header';
import { GlassGroup } from '@/components/glass-motion';
import { palette as c, glass } from '@/constants/theme';
import { GlassInput, GlassChoice } from '@/components/glass';
import { useSQLiteContext } from 'expo-sqlite';
import { useRef, useState } from 'react';
import {
  KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AccountBalance } from '@/core/account-balances';
import { archiveAccount, renameAccount, unarchiveAccount } from '@/core/account-management';
import { createAccount } from '@/core/create-account';
import { parseRupeesToPaise } from '@/core/money';
import { Action, kinds, types, ui } from './account-ui';

type SheetProps = {
  onClose: () => void;
  onSaved: (message: string) => void;
} & ({ mode: 'add'; account?: never } | { mode: 'rename' | 'archive'; account: AccountBalance });

export function AccountSheet({ mode, account, onClose, onSaved }: SheetProps) {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const [name, setName] = useState(account?.name ?? '');
  const [type, setType] = useState<AccountBalance['type']>('bank');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const archiveAction = account?.archived_at ? 'Unarchive' : 'Archive';
  const title = mode === 'add' ? 'Add account' : mode === 'rename' ? 'Edit account' : archiveAction + ' account?';
  const submit = mode === 'archive' ? archiveAction : mode === 'add' ? 'Save account' : 'Save name';
  const close = () => { if (!locked.current) onClose(); };

  async function save() {
    if (locked.current) return;
    if (mode !== 'archive' && !name.trim()) return setError('Enter an account name.');
    const input = amount.trim() || '0';
    const paise = parseRupeesToPaise(input);
    if (paise === null || (mode === 'add' && (!/^\d+(?:\.\d{1,2})?$/.test(input) || Number(input) > 999999999999))) {
      return setError('Enter 0 to 999999999999 rupees with up to two decimal places, without commas.');
    }
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      if (mode === 'archive') {
        const update = account.archived_at ? unarchiveAccount : archiveAccount;
        await update(db, account.id);
        onSaved(account.archived_at ? 'Account unarchived.' : 'Account archived.');
      } else if (mode === 'rename') {
        await renameAccount(db, account.id, name.trim());
        onSaved('Account renamed.');
      } else {
        await createAccount(db, name.trim(), type, paise);
        onSaved('Account added.');
      }
    } catch (cause) {
      console.error(cause);
      setError('Couldn’t save this change. Check the account and try again.');
      locked.current = false;
      setBusy(false);
    }
  }

  return (
    <Modal transparent animationType="fade" onRequestClose={close}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[s.overlay, sheetInsets(insets)]}>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={close} />
        <View style={s.sheet} accessibilityViewIsModal>
          <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
            <PageHeader leading={<Text accessibilityRole="header" style={ui.heading}>{title}</Text>}>
              <Action light label="Cancel" disabled={busy} onPress={close} />
            </PageHeader>
            {mode === 'archive' ? <>
              <Text style={ui.name}>{account.name}</Text>
              <Text style={ui.body}>{account.archived_at
                ? 'This account will be available for new activity again. Its history stays unchanged.'
                : 'New activity will be blocked. Existing records and balances stay in reports. You can unarchive this account later.'}</Text>
            </> : <>
              <View style={ui.group}>
                <Text style={ui.name}>Account name</Text>
                <GlassInput accessibilityLabel="Account name" style={s.input} placeholder="e.g. Everyday account"
                  placeholderTextColor={c.muted} value={name} editable={!busy} onChangeText={setName} />
              </View>
              {mode === 'rename' ? <Text style={ui.body}>Account type and opening balance stay unchanged.</Text> : <>
                <Text style={ui.name}>Account type</Text>
                <GlassGroup style={ui.row}>
                  {types.map(key => (
                    <GlassChoice key={key} radio selected={key === type} style={s.option}
                      disabled={busy} onPress={() => setType(key)} label={kinds[key].label} />
                  ))}
                </GlassGroup>
                <View style={ui.group}>
                  <Text style={ui.name}>Opening balance (₹)</Text>
                  <GlassInput accessibilityLabel="Opening balance in rupees" style={s.input} keyboardType="decimal-pad"
                    placeholder="0.00" placeholderTextColor={c.muted} value={amount} editable={!busy} onChangeText={setAmount} />
                  <Text style={ui.meta}>{type === 'credit'
                    ? 'Reference only. Confirm opening liability and date in the card details after creation.'
                    : 'Leave blank to start at ₹0.00.'}</Text>
                </View>
              </>}
            </>}
            {!!error && <Text accessibilityRole="alert" style={ui.error}>{error}</Text>}
            <Action label={busy ? 'Saving…' : submit} onPress={save} disabled={busy} />
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: c.scrim, alignItems: 'center', justifyContent: 'center' },
  sheet: { width: '100%', maxWidth: 480, maxHeight: '100%', ...glass.sheet, overflow: 'hidden' },
  content: { gap: 16, paddingHorizontal: 16, paddingVertical: 12 },
  option: { flexGrow: 1, flexBasis: '42%', paddingHorizontal: 8 },
  input: { ...glass.input },
});
