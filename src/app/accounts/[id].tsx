import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  getAccountBalances,
  type AccountBalance,
} from '@/core/account-balances';
import {
  getAccountTransferHistory,
  type AccountTransfer,
} from '@/core/account-transfers';
import { archiveAccount, unarchiveAccount } from '@/core/account-management';
import {
  getAccountTransactionHistory,
  type AccountTransactionHistoryRow,
} from '@/core/account-history';

const GREEN = '#236B4C';
const NAVY = '#172D40';
const MUTED = '#78847F';
const formatRupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function transferStatus(transfer: AccountTransfer): string {
  if (transfer.status === 'posted') {
    return transfer.supersedes_transfer_id ? 'Posted correction' : 'Posted';
  }
  return transfer.superseded_by_transfer_id ? 'Voided · corrected' : 'Voided';
}

export default function AccountDetailsScreen() {
  const database = useSQLiteContext();
  const { id } = useLocalSearchParams<{ id: string }>();
  const accountId = typeof id === 'string' ? id : '';
  const [account, setAccount] = useState<AccountBalance | null>(null);
  const [incoming, setIncoming] = useState<AccountTransfer[]>([]);
  const [outgoing, setOutgoing] = useState<AccountTransfer[]>([]);
  const [transactions, setTransactions] = useState<AccountTransactionHistoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [confirmingArchive, setConfirmingArchive] = useState(false);
  const [archiveMessage, setArchiveMessage] = useState('');

  const load = useCallback(async () => {
    if (!accountId) {
      setError('This account could not be found.');
      setLoading(false);
      return;
    }
    try {
      const [accounts, transfers, transactionRows] = await Promise.all([
        getAccountBalances(database),
        getAccountTransferHistory(database, accountId),
        getAccountTransactionHistory(database, accountId),
      ]);
      const selected = accounts.find((item) => item.id === accountId) ?? null;
      setAccount(selected);
      setIncoming(transfers.filter((item) => item.destination_account_id === accountId));
      setOutgoing(transfers.filter((item) => item.source_account_id === accountId));
      setTransactions(transactionRows);
      setError(selected ? '' : 'This account could not be found.');
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load this account.');
    } finally {
      setLoading(false);
    }
  }, [accountId, database]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const confirmArchiveChange = async () => {
    if (!account) return;
    try {
      if (account.archived_at) await unarchiveAccount(database, account.id);
      else await archiveAccount(database, account.id);
      setConfirmingArchive(false);
      setArchiveMessage('');
      await load();
    } catch (actionError) {
      setArchiveMessage(actionError instanceof Error ? actionError.message : 'Could not update this account.');
      setConfirmingArchive(false);
    }
  };

  const renderTransfer = (transfer: AccountTransfer, direction: 'incoming' | 'outgoing') => {
    const counterparty = direction === 'incoming'
      ? transfer.source_account_name
      : transfer.destination_account_name;
    return (
      <Pressable
        key={transfer.id}
        accessibilityRole="button"
        accessibilityLabel={`${direction} transfer from ${counterparty}, ${formatRupees(transfer.amount_paise)}, ${transferStatus(transfer)}`}
        onPress={() => router.push({ pathname: '/transfer-details/[id]', params: { id: transfer.id } } as unknown as import('expo-router').Href)}
        style={styles.transferCard}
      >
        <View style={styles.transferHeading}>
          <Text style={styles.transferAmount}>{formatRupees(transfer.amount_paise)}</Text>
          <Text style={[styles.status, transfer.status === 'voided' && styles.voided]}>{transferStatus(transfer)}</Text>
        </View>
        <Text style={styles.counterparty}>{direction === 'incoming' ? 'From' : 'To'} · {counterparty}</Text>
        <Text style={styles.transferMeta}>{transfer.occurred_at.slice(0, 10)} · {transfer.description}</Text>
        {transfer.supersedes_transfer_id ? (
          <Text style={styles.relation}>Correction of an earlier transfer · tap for details</Text>
        ) : transfer.superseded_by_transfer_id ? (
          <Text style={styles.relation}>Replaced by a correction · tap for details</Text>
        ) : null}
      </Pressable>
    );
  };

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.backButton}>
          <Text style={styles.backText}>‹ Accounts</Text>
        </Pressable>
        {loading ? <ActivityIndicator color={GREEN} size="large" /> : error ? (
          <View style={styles.empty}><Text style={styles.emptyTitle}>{error}</Text></View>
        ) : account ? (
          <>
            <Text style={styles.brand}>FINASTA · ACCOUNT</Text>
            <Text style={styles.title}>{account.name}</Text>
            <Text style={styles.subtitle}>{account.type.charAt(0).toUpperCase() + account.type.slice(1)}</Text>
            {account.archived_at ? <Text style={styles.archivedLabel}>Archived · historical balances and records are retained.</Text> : null}
            <View style={styles.balanceCard}>
              <Text style={styles.balanceLabel}>{account.current_balance_paise === null ? 'Credit account' : 'Current balance'}</Text>
              <Text style={styles.balance}>{formatRupees(account.current_balance_paise ?? account.opening_balance_paise)}</Text>
              {account.current_balance_paise === null ? <Text style={styles.balanceNote}>Credit outstanding is not calculated yet.</Text> : null}
            </View>
            {archiveMessage ? <Text style={styles.actionError}>{archiveMessage}</Text> : null}
            <Pressable style={styles.archiveButton} onPress={() => setConfirmingArchive(true)}>
              <Text style={styles.archiveButtonText}>{account.archived_at ? 'Unarchive account' : 'Archive account'}</Text>
            </Pressable>
            <Section title="Money received" items={incoming} renderItem={(item) => renderTransfer(item, 'incoming')} empty="Incoming transfers will appear here." />
            <Section title="Money sent" items={outgoing} renderItem={(item) => renderTransfer(item, 'outgoing')} empty="Outgoing transfers will appear here." />
            <TransactionSection items={transactions} />
          </>
        ) : null}
      </ScrollView>
      <Modal visible={confirmingArchive} transparent animationType="fade" onRequestClose={() => setConfirmingArchive(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.sectionTitle}>{account?.archived_at ? 'Unarchive this account?' : 'Archive this account?'}</Text>
            <Text style={styles.emptyText}>
              {account?.archived_at
                ? 'This account will be available for new transactions and transfers again. Its history remains unchanged.'
                : 'This account will be removed from new activity selectors. Its history and balance remain in reports; you can unarchive it later.'}
            </Text>
            <View style={styles.modalActions}>
              <Pressable onPress={() => setConfirmingArchive(false)} style={styles.cancelButton}><Text style={styles.cancelText}>Cancel</Text></Pressable>
              <Pressable onPress={() => void confirmArchiveChange()} style={styles.confirmButton}><Text style={styles.confirmText}>{account?.archived_at ? 'Unarchive' : 'Archive'}</Text></Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function Section({ title, items, renderItem, empty }: { title: string; items: AccountTransfer[]; renderItem: (item: AccountTransfer) => React.ReactNode; empty: string }) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeading}><Text style={styles.sectionTitle}>{title}</Text><Text style={styles.count}>{items.length}</Text></View>
      {items.length ? items.map(renderItem) : <View style={styles.empty}><Text style={styles.emptyText}>{empty}</Text></View>}
    </View>
  );
}

function TransactionSection({ items }: { items: AccountTransactionHistoryRow[] }) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeading}><Text style={styles.sectionTitle}>Transactions</Text><Text style={styles.count}>{items.length}</Text></View>
      {items.length === 0 ? <View style={styles.empty}><Text style={styles.emptyText}>Income and expense transactions for this account will appear here. Transfers are listed separately above.</Text></View> : items.map((item) => (
        <View key={item.id} style={styles.transactionCard}>
          <View style={styles.transactionHeading}>
            <Text style={styles.transferAmount}>{item.type === 'income' ? '+' : '−'}{formatRupees(item.amount_paise)}</Text>
            <Text style={[styles.transactionType, item.type === 'income' ? styles.income : styles.expense]}>{item.type === 'income' ? 'Income' : 'Expense'}</Text>
          </View>
          <Text style={styles.counterparty}>{item.description}</Text>
          <Text style={styles.transferMeta}>{item.occurred_at.slice(0, 10)}{item.category_name ? ` · ${item.category_name}` : ''}</Text>
          {item.is_commitment_payment ? <Text style={styles.relation}>Linked commitment payment</Text> : null}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F5F2EA' },
  content: { padding: 24, paddingBottom: 48, width: '100%', maxWidth: 760, alignSelf: 'center' },
  backButton: { alignSelf: 'flex-start', paddingVertical: 8, paddingRight: 12, marginBottom: 18 },
  backText: { color: GREEN, fontWeight: '700', fontSize: 15 },
  brand: { color: GREEN, fontSize: 12, fontWeight: '800', letterSpacing: 2.5, marginBottom: 8 },
  title: { color: NAVY, fontSize: 30, fontWeight: '700' },
  subtitle: { color: MUTED, fontSize: 14, marginTop: 5, textTransform: 'capitalize' },
  balanceCard: { backgroundColor: NAVY, borderRadius: 20, padding: 23, marginTop: 22 },
  balanceLabel: { color: '#C4D2CA', fontSize: 13 },
  balance: { color: '#FFFFFF', fontSize: 30, fontWeight: '700', marginTop: 10 },
  balanceNote: { color: '#C4D2CA', fontSize: 12, marginTop: 8 },
  section: { marginTop: 28 },
  sectionHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  sectionTitle: { color: NAVY, fontWeight: '700', fontSize: 19 },
  count: { color: MUTED, fontSize: 13 },
  transferCard: { backgroundColor: '#FFFFFF', borderRadius: 16, padding: 17, marginBottom: 10 },
  transactionCard: { backgroundColor: '#FFFFFF', borderRadius: 16, padding: 17, marginBottom: 10 },
  transferHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  transactionHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  transferAmount: { color: NAVY, fontSize: 18, fontWeight: '700' },
  status: { color: GREEN, fontSize: 12, fontWeight: '700' },
  voided: { color: MUTED },
  counterparty: { color: NAVY, fontWeight: '600', marginTop: 8 },
  transferMeta: { color: MUTED, fontSize: 12, lineHeight: 18, marginTop: 6 },
  relation: { color: GREEN, fontSize: 12, lineHeight: 18, marginTop: 6 },
  transactionType: { fontSize: 12, fontWeight: '700' },
  income: { color: GREEN },
  expense: { color: '#C65B55' },
  empty: { backgroundColor: '#FFFFFF', borderRadius: 16, padding: 18 },
  emptyTitle: { color: NAVY, fontSize: 17, fontWeight: '700' },
  emptyText: { color: MUTED, fontSize: 13, lineHeight: 19 },
  archivedLabel: { color: MUTED, fontSize: 13, marginTop: 8 },
  archiveButton: { alignSelf: 'flex-start', backgroundColor: '#EAEFE9', borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12, marginTop: 16 },
  archiveButtonText: { color: GREEN, fontWeight: '700' },
  actionError: { color: '#C65B55', marginTop: 12 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(15,30,35,0.48)', justifyContent: 'center', padding: 24 },
  modalCard: { backgroundColor: '#FFFFFF', borderRadius: 20, padding: 22 },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 12, marginTop: 18 },
  cancelButton: { padding: 12 },
  cancelText: { color: MUTED, fontWeight: '700' },
  confirmButton: { backgroundColor: GREEN, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12 },
  confirmText: { color: '#FFFFFF', fontWeight: '700' },
});
