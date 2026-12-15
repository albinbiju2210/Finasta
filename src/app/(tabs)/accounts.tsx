
import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import {
  getAccountBalances,
  getAvailableBalancePaise,
} from '@/core/account-balances';
import { parseRupeesToPaise } from '@/core/money';
import { renameAccount } from '@/core/account-management';
import {
    ActivityIndicator,
    Alert,
    Modal,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';

type AccountType = 'cash' | 'bank' | 'wallet' | 'credit';

type Account = {
  id: string;
  name: string;
  type: AccountType;
  opening_balance_paise: number;
  current_balance_paise: number | null;
  archived_at: string | null;
};

const ACCOUNT_TYPES: AccountType[] = [
  'cash',
  'bank',
  'wallet',
  'credit',
];

const COLORS = {
  background: '#F5F2EA',
  card: '#FFFFFF',
  navy: '#172D40',
  green: '#236B4C',
  secondary: '#78847F',
  border: '#E8E4DA',
  danger: '#C65B55',
};

const formatRupees = (paise: number) =>
  `₹${(paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export default function AccountsScreen() {
  const db = useSQLiteContext();

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalVisible, setModalVisible] = useState(false);
  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [type, setType] = useState<AccountType>('bank');
  const [balance, setBalance] = useState('');

  const loadAccounts = useCallback(async () => {
    try {
      const rows = await getAccountBalances(db);

      setAccounts(rows);
    } catch (error) {
      console.error('Failed to load accounts:', error);
      Alert.alert('Error', 'Could not load accounts.');
    } finally {
      setLoading(false);
    }
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      void loadAccounts();
    }, [loadAccounts])
  );

  const availableBalancePaise = getAvailableBalancePaise(accounts);
  const availableAccountCount = accounts.filter(
    (account) => account.current_balance_paise !== null
  ).length;

  const saveAccount = async () => {
    const trimmedName = name.trim();

    if (!trimmedName) {
      Alert.alert('Missing name', 'Please enter an account name.');
      return;
    }

    if (editingAccountId) {
      try {
        await renameAccount(db, editingAccountId, trimmedName);
        setEditingAccountId(null);
        setModalVisible(false);
        await loadAccounts();
      } catch (error) {
        console.error('Failed to rename account:', error);
        Alert.alert('Error', 'Could not update this account name.');
      }
      return;
    }

    const amount = Number(balance || '0');
    const amountPaise = parseRupeesToPaise(balance || '0');

    if (
      amountPaise === null ||
      !Number.isFinite(amount) ||
      amount < 0 ||
      amount > 999999999999
    ) {
      Alert.alert('Invalid balance', 'Enter a valid non-negative balance.');
      return;
    }

    try {
      await db.runAsync(
        `INSERT INTO accounts
          (id, name, type, opening_balance_paise)
         VALUES (?, ?, ?, ?)`,
        `account_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        trimmedName,
        type,
        amountPaise
      );

      setName('');
      setBalance('');
      setType('bank');
      setEditingAccountId(null);
      setModalVisible(false);

      await loadAccounts();
    } catch (error) {
      console.error('Failed to save account:', error);
      Alert.alert('Error', 'Could not save this account.');
    }
  };

  const openAddModal = () => {
    setEditingAccountId(null);
    setName('');
    setBalance('');
    setType('bank');
    setModalVisible(true);
  };

  const openEditModal = (account: Account) => {
    setEditingAccountId(account.id);
    setName(account.name);
    setModalVisible(true);
  };

  const closeModal = () => {
    setModalVisible(false);
    setEditingAccountId(null);
  };

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <View>
            <Text style={styles.brand}>FINASTA</Text>
            <Text style={styles.heading}>Accounts</Text>
            <Text style={styles.subtitle}>
              All your money, in one place.
            </Text>
          </View>

          <View style={styles.headerActions}>
            <Pressable style={styles.transferButton} onPress={() => router.push('/transfers' as import('expo-router').Href)}>
              <Text style={styles.transferButtonText}>Transfer</Text>
            </Pressable>
            <Pressable style={styles.addButton} onPress={openAddModal}>
              <Text style={styles.addButtonText}>+ Add</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>Available balance</Text>
          <Text style={styles.summaryAmount}>
            {formatRupees(availableBalancePaise)}
          </Text>
          <Text style={styles.summaryFooter}>
            Across {availableAccountCount} cash, bank, and wallet{' '}
            {availableAccountCount === 1 ? 'account' : 'accounts'}. Archived account balances remain included.
          </Text>
        </View>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Your accounts</Text>
          <Text style={styles.accountCount}>{accounts.length} total</Text>
        </View>

        {loading ? (
          <ActivityIndicator color={COLORS.green} size="large" />
        ) : accounts.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyIcon}>◫</Text>
            <Text style={styles.emptyTitle}>No accounts yet</Text>
            <Text style={styles.emptyText}>
              Add your first account to start tracking your money.
            </Text>
            <Pressable style={styles.emptyButton} onPress={openAddModal}>
              <Text style={styles.emptyButtonText}>Create account</Text>
            </Pressable>
          </View>
        ) : (
          accounts.map((account) => (
            <View key={account.id} style={styles.accountCard}>
              <View style={styles.accountIcon}>
                <Text style={styles.accountIconText}>
                  {account.type === 'cash'
                    ? '₹'
                    : account.type === 'bank'
                      ? '▤'
                      : account.type === 'wallet'
                        ? '▣'
                        : '▱'}
                </Text>
              </View>

              <Pressable
                style={styles.accountInfo}
                onPress={() => router.push({ pathname: '/accounts/[id]', params: { id: account.id } } as unknown as import('expo-router').Href)}
                accessibilityRole="button"
                accessibilityLabel={`View ${account.name} details`}
              >
                <Text style={styles.accountName}>{account.name}</Text>
                <Text style={styles.accountType}>
                  {account.archived_at ? 'Archived · ' : ''}
                  {account.type.charAt(0).toUpperCase() + account.type.slice(1)}
                </Text>
              </Pressable>

              <View style={styles.accountBalanceContainer}>
                <Text style={styles.accountBalanceLabel}>
                  {account.current_balance_paise === null
                    ? 'Opening balance'
                    : 'Current balance'}
                </Text>
                <Text style={styles.accountBalance}>
                  {formatRupees(
                    account.current_balance_paise ??
                      account.opening_balance_paise
                  )}
                </Text>
              </View>

              <Pressable
                style={styles.editButton}
                onPress={() => openEditModal(account)}
                accessibilityRole="button"
                accessibilityLabel={`Rename ${account.name}`}
              >
                <Text style={styles.editButtonText}>Edit</Text>
              </Pressable>
            </View>
          ))
        )}
      </ScrollView>

      <Modal
        visible={modalVisible}
        transparent
        animationType="slide"
        onRequestClose={closeModal}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingAccountId ? 'Edit account name' : 'New account'}
              </Text>
              <Pressable onPress={closeModal}>
                <Text style={styles.closeButton}>✕</Text>
              </Pressable>
            </View>

            <Text style={styles.inputLabel}>Account name</Text>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="e.g. HDFC Savings"
              placeholderTextColor="#A0AAA4"
              style={styles.input}
            />

            {editingAccountId ? (
              <Text style={styles.editHelper}>
                Account type and opening balance stay unchanged to preserve existing balances and transaction history.
              </Text>
            ) : (
              <>
            <Text style={styles.inputLabel}>Account type</Text>
            <View style={styles.typeGrid}>
              {ACCOUNT_TYPES.map((item) => (
                <Pressable
                  key={item}
                  onPress={() => setType(item)}
                  style={[
                    styles.typeButton,
                    type === item && styles.typeButtonSelected,
                  ]}
                >
                  <Text
                    style={[
                      styles.typeButtonText,
                      type === item && styles.typeButtonTextSelected,
                    ]}
                  >
                    {item.charAt(0).toUpperCase() + item.slice(1)}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Text style={styles.inputLabel}>Opening balance (₹)</Text>
            <TextInput
              value={balance}
              onChangeText={setBalance}
              placeholder="0.00"
              placeholderTextColor="#A0AAA4"
              keyboardType="decimal-pad"
              style={styles.input}
            />

              </>
            )}

            <Pressable style={styles.saveButton} onPress={saveAccount}>
              <Text style={styles.saveButtonText}>
                {editingAccountId ? 'Save name' : 'Save account'}
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  content: {
    padding: 24,
    paddingBottom: 48,
    width: '100%',
    maxWidth: 900,
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 28,
  },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  transferButton: { borderWidth: 1, borderColor: COLORS.green, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 14 },
  transferButtonText: { color: COLORS.green, fontWeight: '700', fontSize: 14 },
  brand: {
    color: COLORS.green,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 3,
    marginBottom: 8,
  },
  heading: {
    fontSize: 30,
    fontWeight: '700',
    color: COLORS.navy,
  },
  subtitle: {
    color: COLORS.secondary,
    fontSize: 14,
    marginTop: 5,
  },
  addButton: {
    backgroundColor: COLORS.green,
    paddingHorizontal: 20,
    paddingVertical: 13,
    borderRadius: 14,
  },
  addButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
  summaryCard: {
    backgroundColor: COLORS.navy,
    padding: 25,
    borderRadius: 22,
    marginBottom: 32,
  },
  summaryLabel: {
    color: '#C4D2CA',
    fontSize: 13,
  },
  summaryAmount: {
    color: '#FFFFFF',
    fontSize: 32,
    fontWeight: '700',
    marginTop: 12,
  },
  summaryFooter: {
    color: '#C4D2CA',
    fontSize: 12,
    marginTop: 10,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  sectionTitle: {
    color: COLORS.navy,
    fontSize: 19,
    fontWeight: '700',
  },
  accountCount: {
    color: COLORS.secondary,
    fontSize: 13,
  },
  accountCard: {
    backgroundColor: COLORS.card,
    borderRadius: 17,
    padding: 17,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  accountIcon: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: '#EAEFE9',
    justifyContent: 'center',
    alignItems: 'center',
  },
  accountIconText: {
    color: COLORS.green,
    fontSize: 22,
    fontWeight: '700',
  },
  accountInfo: {
    flex: 1,
    marginLeft: 14,
  },
  accountName: {
    color: COLORS.navy,
    fontWeight: '700',
    fontSize: 15,
  },
  accountType: {
    color: COLORS.secondary,
    fontSize: 12,
    marginTop: 5,
  },
  accountBalance: {
    color: COLORS.navy,
    fontSize: 15,
    fontWeight: '700',
  },
  accountBalanceContainer: {
    alignItems: 'flex-end',
    marginLeft: 10,
  },
  editButton: {
    paddingVertical: 8,
    paddingHorizontal: 10,
    marginLeft: 8,
  },
  editButtonText: {
    color: COLORS.green,
    fontSize: 13,
    fontWeight: '700',
  },
  editHelper: {
    color: COLORS.secondary,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 16,
  },
  accountBalanceLabel: {
    color: COLORS.secondary,
    fontSize: 10,
    marginBottom: 4,
  },
  emptyCard: {
    backgroundColor: COLORS.card,
    borderRadius: 20,
    padding: 30,
    alignItems: 'center',
  },
  emptyIcon: {
    fontSize: 38,
    color: COLORS.green,
    marginBottom: 12,
  },
  emptyTitle: {
    color: COLORS.navy,
    fontSize: 18,
    fontWeight: '700',
  },
  emptyText: {
    color: COLORS.secondary,
    textAlign: 'center',
    lineHeight: 21,
    marginTop: 8,
    maxWidth: 280,
  },
  emptyButton: {
    backgroundColor: COLORS.green,
    paddingHorizontal: 22,
    paddingVertical: 13,
    borderRadius: 13,
    marginTop: 20,
  },
  emptyButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 30, 35, 0.48)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: COLORS.background,
    padding: 24,
    paddingBottom: 36,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 25,
  },
  modalTitle: {
    color: COLORS.navy,
    fontSize: 23,
    fontWeight: '700',
  },
  closeButton: {
    color: COLORS.secondary,
    fontSize: 22,
    padding: 5,
  },
  inputLabel: {
    color: COLORS.navy,
    fontWeight: '600',
    fontSize: 13,
    marginBottom: 9,
    marginTop: 16,
  },
  input: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: 13,
    paddingHorizontal: 15,
    paddingVertical: 14,
    fontSize: 15,
    color: COLORS.navy,
  },
  typeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 9,
  },
  typeButton: {
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.card,
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 16,
  },
  typeButtonSelected: {
    borderColor: COLORS.green,
    backgroundColor: '#EAEFE9',
  },
  typeButtonText: {
    color: COLORS.secondary,
    fontSize: 13,
    fontWeight: '600',
  },
  typeButtonTextSelected: {
    color: COLORS.green,
  },
  saveButton: {
    backgroundColor: COLORS.green,
    borderRadius: 14,
    padding: 16,
    alignItems: 'center',
    marginTop: 28,
  },
  saveButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 15,
  },
});
