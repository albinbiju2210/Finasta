
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { updateTransaction } from '@/core/transaction-service';
import { getActiveAccounts } from '@/core/account-management';
import { parseRupeesToPaise } from '@/core/money';
import {
    ActivityIndicator,
    Alert,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';

type TransactionType = 'income' | 'expense';

type Account = {
  id: string;
  name: string;
  type: string;
};

type Category = {
  id: string;
  name: string;
  type: TransactionType;
};

type Transaction = {
  id: string;
  account_id: string;
  category_id: string | null;
  type: TransactionType;
  amount_paise: number;
  description: string;
  category_name: string | null;
  account_name: string;
  account_archived_at: string | null;
  occurred_at: string;
  is_commitment_payment: number;
};

const GREEN = '#236B4C';
const NAVY = '#172D40';
const MUTED = '#78847F';

const formatRupees = (paise: number) =>
  `₹${(paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const localDate = () => {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export default function TransactionsScreen() {
  const db = useSQLiteContext();

  const [type, setType] = useState<TransactionType>('expense');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(localDate());

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);

  const [selectedAccount, setSelectedAccount] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingLinkedPayment, setEditingLinkedPayment] = useState(false);
  const [message, setMessage] = useState('');

  const filteredCategories = categories.filter(
    (category) => category.type === type
  );
  const archivedCurrentAccount = editingId
    ? transactions.find((transaction) =>
        transaction.id === editingId &&
        transaction.account_id === selectedAccount &&
        transaction.account_archived_at !== null
      )
    : undefined;

  const loadData = useCallback(async () => {
    try {
      const [accountRows, categoryRows, transactionRows] =
        await Promise.all([
          getActiveAccounts(db),
          db.getAllAsync<Category>(
            `SELECT id, name, type FROM categories ORDER BY name ASC`
          ),
          db.getAllAsync<Transaction>(
            `SELECT
              t.id,
              t.account_id,
              t.category_id,
              t.type,
              t.amount_paise,
              t.description,
              t.occurred_at,
              c.name AS category_name,
              a.name AS account_name,
              a.archived_at AS account_archived_at,
              EXISTS (
                SELECT 1
                FROM commitment_payments cp
                WHERE cp.transaction_id = t.id
              ) AS is_commitment_payment
             FROM transactions t
             LEFT JOIN categories c ON c.id = t.category_id
             INNER JOIN accounts a ON a.id = t.account_id
             ORDER BY t.occurred_at DESC, t.created_at DESC
             LIMIT 20`
          ),
        ]);

      setAccounts(accountRows);
      setCategories(categoryRows);
      setTransactions(transactionRows);

      setSelectedAccount((current) =>
        accountRows.some((account) => account.id === current)
          ? current
          : transactionRows.some((transaction) =>
              transaction.id === editingId &&
              transaction.account_id === current &&
              transaction.account_archived_at !== null
            )
            ? current
          : accountRows[0]?.id ?? ''
      );

      setSelectedCategory((current) =>
        categoryRows.some(
          (category) => category.id === current && category.type === type
        )
          ? current
          : categoryRows.find((category) => category.type === type)?.id ?? ''
      );
    } catch (error) {
      console.error('Failed to load transaction data:', error);
      setMessage('Could not load transaction data.');
    } finally {
      setLoading(false);
    }
  }, [db, editingId, type]);

  useFocusEffect(
    useCallback(() => {
      void loadData();
    }, [loadData])
  );

  const changeType = (nextType: TransactionType) => {
    setType(nextType);
    setSelectedCategory(
      categories.find((category) => category.type === nextType)?.id ?? ''
    );
    setMessage('');
  };

  const editTransaction = (transaction: Transaction) => {
    setEditingId(transaction.id);
    setEditingLinkedPayment(transaction.is_commitment_payment === 1);
    setType(transaction.type);
    setAmount((transaction.amount_paise / 100).toFixed(2));
    setDescription(transaction.description);
    setDate(transaction.occurred_at.slice(0, 10));
    setSelectedAccount(transaction.account_id);
    setSelectedCategory(transaction.category_id ?? '');
    setMessage('Editing transaction. Update the details and save.');
  };

  const deleteTransaction = (transaction: Transaction) => {
    if (transaction.is_commitment_payment === 1) {
      setMessage(
        'This transaction is linked to a commitment payment and cannot be deleted here.'
      );
      return;
    }

    const performDelete = async () => {
      try {
        await db.runAsync(
          'DELETE FROM transactions WHERE id = ?',
          transaction.id
        );

        if (editingId === transaction.id) {
          setEditingId(null);
          setEditingLinkedPayment(false);
          setAmount('');
          setDescription('');
          setDate(localDate());
        }

        setMessage('Transaction deleted successfully.');
        await loadData();
      } catch (error) {
        console.error('Failed to delete transaction:', error);
        setMessage('Could not delete transaction. Please try again.');
      }
    };

    const confirmationMessage =
      `Are you sure you want to delete "${transaction.description}"? This action cannot be undone.`;

    if (Platform.OS === 'web') {
      if (window.confirm(confirmationMessage)) {
        void performDelete();
      }
      return;
    }

    Alert.alert(
      'Delete transaction?',
      confirmationMessage,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => void performDelete(),
        },
      ]
    );
  };

  const saveTransaction = async () => {
    const numericAmount = Number(amount);
    const amountPaise = parseRupeesToPaise(amount);

    if (
      amountPaise === null ||
      !Number.isFinite(numericAmount) ||
      numericAmount <= 0
    ) {
      setMessage('Enter a valid amount greater than zero.');
      return;
    }

    if (!selectedAccount) {
      setMessage('Please create an account first.');
      return;
    }

    if (!selectedCategory) {
      setMessage('Please select a category.');
      return;
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setMessage('Enter the date in YYYY-MM-DD format.');
      return;
    }

    const parsedDate = new Date(`${date}T12:00:00`);

    if (
      Number.isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== date
    ) {
      setMessage('Enter a valid calendar date.');
      return;
    }

    setSaving(true);
    setMessage('');

    try {
      const category = categories.find(
        (item) => item.id === selectedCategory && item.type === type
      );

      if (!category) {
        setMessage('Please select a valid category.');
        return;
      }

      const transactionDescription = description.trim() || category.name;
      const occurredAt = `${date}T12:00:00`;

      if (editingId) {
        await updateTransaction(db, {
          transactionId: editingId,
          accountId: selectedAccount,
          categoryId: selectedCategory,
          type,
          amountPaise,
          description: transactionDescription,
          occurredAt,
        });

        setMessage('Transaction updated successfully.');
      } else {
        const id = `txn_${Date.now()}_${Math.random()
          .toString(36)
          .slice(2, 8)}`;

        await db.runAsync(
          `INSERT INTO transactions
            (id, account_id, category_id, type, amount_paise,
             description, occurred_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          id,
          selectedAccount,
          selectedCategory,
          type,
          amountPaise,
          transactionDescription,
          occurredAt
        );

        setMessage('Transaction saved successfully.');
      }

      setEditingId(null);
      setEditingLinkedPayment(false);
      setAmount('');
      setDescription('');
      setDate(localDate());
      await loadData();
    } catch (error) {
      console.error('Failed to save transaction:', error);
      setMessage('Could not save transaction. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Text style={styles.brand}>FINASTA</Text>
          <Text style={styles.heading}>Transactions</Text>
          <Text style={styles.subtitle}>
            Keep track of every rupee.
          </Text>
        </View>

        <View style={styles.formCard}>
          <Text style={styles.sectionTitle}>
            {editingId ? 'Edit transaction' : 'New transaction'}
          </Text>

          <View style={styles.toggle}>
            <Pressable
              onPress={() => changeType('income')}
              disabled={editingLinkedPayment}
              style={[
                styles.toggleButton,
                type === 'income' && styles.incomeSelected,
                editingLinkedPayment && styles.disabledButton,
              ]}
            >
              <Text
                style={[
                  styles.toggleText,
                  type === 'income' && styles.selectedText,
                ]}
              >
                Income
              </Text>
            </Pressable>

            <Pressable
              onPress={() => changeType('expense')}
              disabled={editingLinkedPayment}
              style={[
                styles.toggleButton,
                type === 'expense' && styles.expenseSelected,
                editingLinkedPayment && styles.disabledButton,
              ]}
            >
              <Text
                style={[
                  styles.toggleText,
                  type === 'expense' && styles.selectedText,
                ]}
              >
                Expense
              </Text>
            </Pressable>
          </View>

          <Text style={styles.label}>Amount</Text>

          <View style={styles.amountContainer}>
            <Text style={styles.currency}>₹</Text>
            <TextInput
              value={amount}
              onChangeText={setAmount}
              placeholder="0.00"
              placeholderTextColor="#A0AAA4"
              keyboardType="decimal-pad"
              editable={!editingLinkedPayment}
              style={styles.amountInput}
            />
          </View>
          {editingLinkedPayment ? (
            <Text style={styles.helper}>
              The amount and expense type are controlled by this linked
              commitment payment.
            </Text>
          ) : null}

          <Text style={styles.label}>Category</Text>

          {loading ? (
            <ActivityIndicator color={GREEN} />
          ) : filteredCategories.length === 0 ? (
            <Text style={styles.helper}>
              No categories available for this type.
            </Text>
          ) : (
            <View style={styles.options}>
              {filteredCategories.map((category) => (
                <Pressable
                  key={category.id}
                  onPress={() => setSelectedCategory(category.id)}
                  style={[
                    styles.option,
                    selectedCategory === category.id &&
                      styles.optionSelected,
                  ]}
                >
                  <Text
                    style={[
                      styles.optionText,
                      selectedCategory === category.id &&
                        styles.optionTextSelected,
                    ]}
                  >
                    {category.name}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}

          <Text style={styles.label}>Account</Text>

          {accounts.length === 0 && !archivedCurrentAccount ? (
            <Text style={styles.helper}>
              No active accounts found. Create or unarchive an account first.
            </Text>
          ) : (
            <View style={styles.options}>
              {archivedCurrentAccount ? (
                <View style={[styles.option, styles.optionSelected, styles.archivedOption]}>
                  <Text style={[styles.optionText, styles.optionTextSelected]}>
                    {archivedCurrentAccount.account_name} · archived (current record)
                  </Text>
                </View>
              ) : null}
              {accounts.map((account) => (
                <Pressable
                  key={account.id}
                  onPress={() => setSelectedAccount(account.id)}
                  style={[
                    styles.option,
                    selectedAccount === account.id &&
                      styles.optionSelected,
                  ]}
                >
                  <Text
                    style={[
                      styles.optionText,
                      selectedAccount === account.id &&
                        styles.optionTextSelected,
                    ]}
                  >
                    {account.name}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}

          <Text style={styles.label}>Description</Text>
          <TextInput
            value={description}
            onChangeText={setDescription}
            placeholder="What was this transaction for?"
            placeholderTextColor="#A0AAA4"
            style={styles.input}
          />

          <Text style={styles.label}>Date</Text>
          <TextInput
            value={date}
            onChangeText={setDate}
            placeholder="YYYY-MM-DD"
            placeholderTextColor="#A0AAA4"
            style={styles.input}
          />

          {message ? (
            <Text style={styles.message}>{message}</Text>
          ) : null}

          <Pressable
            onPress={saveTransaction}
            disabled={saving || loading || accounts.length === 0}
            style={[
              styles.saveButton,
              (saving || loading || accounts.length === 0) &&
                styles.disabledButton,
            ]}
          >
            <Text style={styles.saveButtonText}>
              {saving
                ? 'Saving...'
                : editingId
                  ? 'Update transaction'
                  : 'Save transaction'}
            </Text>
          </Pressable>
          {editingId && (
            <Pressable
              onPress={() => {
                setEditingId(null);
                setEditingLinkedPayment(false);
                setAmount('');
                setDescription('');
                setDate(localDate());
                setMessage('');
              }}
              style={styles.cancelButton}
            >
              <Text style={styles.cancelButtonText}>Cancel editing</Text>
            </Pressable>
          )}
        </View>

        <View style={styles.historyHeader}>
          <Text style={styles.sectionTitle}>Recent transactions</Text>
          <Text style={styles.helper}>Latest 20</Text>
        </View>

        {loading ? (
          <ActivityIndicator color={GREEN} />
        ) : transactions.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>No transactions yet</Text>
            <Text style={styles.helper}>
              Your saved transactions will appear here.
            </Text>
          </View>
        ) : (
          transactions.map((transaction) => (
            <View key={transaction.id} style={styles.transactionCard}>
              <View style={styles.transactionInfo}>
                <Text style={styles.transactionName}>
                  {transaction.description}
                </Text>
                <Text style={styles.transactionMeta}>
                  {transaction.category_name ?? 'Uncategorised'} ·{' '}
                  {transaction.account_name}
                </Text>
                <Text style={styles.transactionDate}>
                  {transaction.occurred_at.slice(0, 10)}
                </Text>
              </View>

              <Text
                style={[
                  styles.transactionAmount,
                  transaction.type === 'income'
                    ? styles.incomeText
                    : styles.expenseText,
                ]}
              >
                {transaction.type === 'income' ? '+' : '-'}
                {formatRupees(transaction.amount_paise)}
              </Text>
              <Pressable
                onPress={() => editTransaction(transaction)}
                style={styles.editButton}
              >
                <Text style={styles.editButtonText}>Edit</Text>
              </Pressable>
              <Pressable
                onPress={() => deleteTransaction(transaction)}
                disabled={transaction.is_commitment_payment === 1}
                style={[
                  styles.deleteButton,
                  transaction.is_commitment_payment === 1 &&
                    styles.disabledButton,
                ]}
              >
                <Text style={styles.deleteButtonText}>
                  {transaction.is_commitment_payment === 1
                    ? 'Linked'
                    : 'Delete'}
                </Text>
              </Pressable>
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#F5F2EA',
  },
  content: {
    padding: 24,
    paddingBottom: 48,
    width: '100%',
    maxWidth: 900,
    alignSelf: 'center',
  },
  header: {
    marginBottom: 25,
  },
  brand: {
    color: GREEN,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 3,
    marginBottom: 8,
  },
  heading: {
    color: NAVY,
    fontSize: 30,
    fontWeight: '700',
  },
  subtitle: {
    color: MUTED,
    fontSize: 14,
    marginTop: 5,
  },
  formCard: {
    backgroundColor: '#FFFFFF',
    padding: 21,
    borderRadius: 21,
  },
  sectionTitle: {
    color: NAVY,
    fontSize: 19,
    fontWeight: '700',
  },
  toggle: {
    flexDirection: 'row',
    backgroundColor: '#F1F1EC',
    borderRadius: 13,
    padding: 4,
    marginTop: 20,
  },
  toggleButton: {
    flex: 1,
    padding: 13,
    borderRadius: 10,
    alignItems: 'center',
  },
  incomeSelected: {
    backgroundColor: '#E1EEE5',
  },
  expenseSelected: {
    backgroundColor: '#F4E7E3',
  },
  toggleText: {
    color: MUTED,
    fontWeight: '600',
  },
  selectedText: {
    color: GREEN,
    fontWeight: '700',
  },
  label: {
    color: NAVY,
    fontSize: 13,
    fontWeight: '600',
    marginTop: 21,
    marginBottom: 10,
  },
  amountContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E8E4DA',
    borderRadius: 13,
    paddingHorizontal: 15,
  },
  currency: {
    fontSize: 23,
    color: GREEN,
    fontWeight: '700',
  },
  amountInput: {
    flex: 1,
    color: NAVY,
    fontSize: 27,
    fontWeight: '700',
    paddingVertical: 13,
    paddingLeft: 10,
  },
  options: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 9,
  },
  option: {
    borderWidth: 1,
    borderColor: '#E8E4DA',
    borderRadius: 11,
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
  optionSelected: {
    backgroundColor: '#EAEFE9',
    borderColor: GREEN,
  },
  optionText: {
    color: MUTED,
    fontSize: 13,
    fontWeight: '500',
  },
  optionTextSelected: {
    color: GREEN,
    fontWeight: '700',
  },
  archivedOption: { opacity: 0.75 },
  input: {
    borderWidth: 1,
    borderColor: '#E8E4DA',
    borderRadius: 12,
    padding: 14,
    color: NAVY,
    fontSize: 14,
  },
  helper: {
    color: MUTED,
    fontSize: 13,
    lineHeight: 20,
  },
  message: {
    color: GREEN,
    fontSize: 13,
    marginTop: 18,
    lineHeight: 20,
  },
  saveButton: {
    backgroundColor: GREEN,
    borderRadius: 13,
    padding: 16,
    alignItems: 'center',
    marginTop: 24,
  },
  disabledButton: {
    opacity: 0.5,
  },
  saveButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 15,
  },
  cancelButton: {
    marginTop: 10,
    padding: 14,
    alignItems: 'center',
    borderRadius: 12,
    backgroundColor: '#F1F1EC',
  },
  cancelButtonText: {
    color: MUTED,
    fontWeight: '600',
    fontSize: 14,
  },
  historyHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 32,
    marginBottom: 15,
  },
  transactionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 15,
    padding: 16,
    marginBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
  },
  transactionInfo: {
    flex: 1,
    paddingRight: 10,
  },
  transactionName: {
    color: NAVY,
    fontSize: 14,
    fontWeight: '700',
  },
  transactionMeta: {
    color: MUTED,
    fontSize: 12,
    marginTop: 5,
  },
  transactionDate: {
    color: MUTED,
    fontSize: 11,
    marginTop: 5,
  },
  transactionAmount: {
    fontSize: 14,
    fontWeight: '700',
  },
  editButton: {
    backgroundColor: '#EAEFE9',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 9,
    marginLeft: 10,
  },
  editButtonText: {
    color: GREEN,
    fontSize: 12,
    fontWeight: '700',
  },
  deleteButton: {
    backgroundColor: '#F4E7E3',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 9,
    marginLeft: 6,
  },
  deleteButtonText: {
    color: '#C65B55',
    fontSize: 12,
    fontWeight: '700',
  },
  incomeText: {
    color: GREEN,
  },
  expenseText: {
    color: '#C65B55',
  },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 22,
    gap: 8,
  },
  emptyTitle: {
    color: NAVY,
    fontWeight: '700',
    fontSize: 16,
  },
});
