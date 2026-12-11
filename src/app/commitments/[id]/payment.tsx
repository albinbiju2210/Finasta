import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  useFocusEffect,
  useLocalSearchParams,
  useRouter,
} from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { recordCommitmentPayment } from '@/core/commitment-payments';

const COLORS = {
  background: '#F5F2EA',
  navy: '#172D40',
  green: '#236B4C',
  muted: '#78847F',
  white: '#FFFFFF',
  border: '#E5E5E0',
};

type Commitment = {
  id: string;
  name: string;
  amount_paise: number;
  frequency: string;
  next_due_date: string | null;
  is_active: number;
};

type Account = {
  id: string;
  name: string;
  type: string;
};

type Category = {
  id: string;
  name: string;
};

function getLocalDate() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

function formatAmount(paise: number) {
  return `₹${(paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function RecordPaymentScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();

  const [commitment, setCommitment] = useState<Commitment | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);

  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');

  const [amount, setAmount] = useState('');
  const [paidDate, setPaidDate] = useState(getLocalDate());
  const [nextDueDate, setNextDueDate] = useState('');
  const [notes, setNotes] = useState('');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [statusType, setStatusType] = useState<'success' | 'error' | ''>('');

  const loadData = useCallback(async () => {
    try {
      const [commitmentResult, accountResults, categoryResults] =
        await Promise.all([
          db.getFirstAsync<Commitment>(
            `SELECT id, name, amount_paise, frequency,
                    next_due_date, is_active
             FROM financial_commitments
             WHERE id = ?`,
            id
          ),
          db.getAllAsync<Account>(
            `SELECT id, name, type
             FROM accounts
             ORDER BY created_at DESC`
          ),
          db.getAllAsync<Category>(
            `SELECT id, name
             FROM categories
             WHERE type = 'expense'
             ORDER BY name`
          ),
        ]);

      setCommitment(commitmentResult ?? null);
      setAccounts(accountResults);
      setCategories(categoryResults);

      if (accountResults.length > 0) {
        setAccountId((current) => current || accountResults[0].id);
      }

      if (categoryResults.length > 0) {
        const billsCategory = categoryResults.find(
          (category) => category.name.toLowerCase() === 'bills'
        );

        setCategoryId(
          (current) =>
            current || billsCategory?.id || categoryResults[0].id
        );
      }

      if (commitmentResult) {
        setAmount((current) =>
          current || (commitmentResult.amount_paise / 100).toFixed(2)
        );
      }
    } catch (error) {
      console.error('Failed to load payment form:', error);
      Alert.alert('Error', 'Could not load payment information.');
    } finally {
      setLoading(false);
    }
  }, [db, id]);

  useFocusEffect(
    useCallback(() => {
      void loadData();
    }, [loadData])
  );

  const savePayment = async () => {
    if (saving) return;

    if (!commitment || commitment.is_active !== 1) {
      setStatusType('error');
      setStatusMessage('This commitment is not active.');
      return;
    }

    if (!accountId || !categoryId) {
      setStatusType('error');
      setStatusMessage('Select an account and expense category.');
      return;
    }

    const trimmedAmount = amount.trim();

    if (!/^\d+(\.\d{1,2})?$/.test(trimmedAmount)) {
      setStatusType('error');
      setStatusMessage('Enter a valid amount with up to two decimal places.');
      return;
    }

    const [whole, decimal = ''] = trimmedAmount.split('.');
    const paymentAmountPaise =
      Number(whole) * 100 + Number(decimal.padEnd(2, '0'));

    if (!Number.isSafeInteger(paymentAmountPaise) || paymentAmountPaise <= 0) {
      setStatusType('error');
      setStatusMessage('Enter a valid positive payment amount.');
      return;
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(paidDate)) {
      setStatusType('error');
      setStatusMessage('Use the date format YYYY-MM-DD.');
      return;
    }

    if (
      commitment.frequency === 'custom' &&
      !/^\d{4}-\d{2}-\d{2}$/.test(nextDueDate)
    ) {
      setStatusType('error');
      setStatusMessage('Enter the next due date for this custom commitment.');
      return;
    }

    setSaving(true);
    setStatusMessage('');
    setStatusType('');

    try {
      const result = await recordCommitmentPayment(db, {
        commitmentId: commitment.id,
        accountId,
        categoryId,
        paymentAmountPaise,
        paidAt: new Date(`${paidDate}T12:00:00`).toISOString(),
        dueDate: commitment.next_due_date ?? undefined,
        nextDueDate: nextDueDate.trim() || undefined,
        notes: notes.trim() || undefined,
      });

      setStatusType('success');
      setStatusMessage(
        `Payment recorded successfully!\n\n` +
        `Installment: ${result.installmentNumber}\n` +
        `Interest: ${formatAmount(result.interestPaidPaise)}\n` +
        `Principal: ${formatAmount(result.principalPaidPaise)}\n` +
        `Unapplied: ${formatAmount(result.unappliedPaise)}\n` +
        `Outstanding: ${formatAmount(result.outstandingPrincipalPaise)}\n` +
        `Remaining installments: ${result.remainingInstallments}`
      );
    } catch (error) {
      console.error('Failed to record commitment payment:', error);
      setStatusType('error');
      setStatusMessage(
        error instanceof Error ? error.message : 'Could not record payment.'
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={COLORS.green} />
      </View>
    );
  }

  if (!commitment) {
    return (
      <View style={styles.screen}>
        <Text style={styles.heading}>Commitment not found</Text>
        <Pressable style={styles.button} onPress={() => router.back()}>
          <Text style={styles.buttonText}>Go Back</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <Pressable onPress={() => router.back()}>
        <Text style={styles.back}>← Back to loan</Text>
      </Pressable>

      <Text style={styles.brand}>FINASTA</Text>
      <Text style={styles.heading}>Record Payment</Text>
      <Text style={styles.subtitle}>{commitment.name}</Text>

      <View style={styles.summaryCard}>
        <Text style={styles.summaryLabel}>Scheduled payment</Text>
        <Text style={styles.summaryAmount}>
          {formatAmount(commitment.amount_paise)}
        </Text>
        <Text style={styles.summaryLabel}>
          Next due: {commitment.next_due_date ?? 'Not scheduled'}
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Payment amount</Text>
        <TextInput
          style={styles.amountInput}
          value={amount}
          onChangeText={setAmount}
          keyboardType="decimal-pad"
          placeholder="0.00"
          placeholderTextColor={COLORS.muted}
        />
        <Text style={styles.helper}>
          You can enter a full or partial payment.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Pay from account</Text>

        {accounts.length === 0 ? (
          <Text style={styles.helper}>No accounts found. Add an account first.</Text>
        ) : (
          accounts.map((account) => (
            <Pressable
              key={account.id}
              style={[
                styles.option,
                accountId === account.id && styles.optionSelected,
              ]}
              onPress={() => setAccountId(account.id)}
            >
              <View>
                <Text style={styles.optionTitle}>{account.name}</Text>
                <Text style={styles.optionSubtitle}>
                  {account.type.toUpperCase()}
                </Text>
              </View>
              <Text style={styles.optionMark}>
                {accountId === account.id ? '✓' : ''}
              </Text>
            </Pressable>
          ))
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Expense category</Text>

        {categories.length === 0 ? (
          <Text style={styles.helper}>No expense categories found.</Text>
        ) : (
          categories.map((category) => (
            <Pressable
              key={category.id}
              style={[
                styles.option,
                categoryId === category.id && styles.optionSelected,
              ]}
              onPress={() => setCategoryId(category.id)}
            >
              <Text style={styles.optionTitle}>{category.name}</Text>
              <Text style={styles.optionMark}>
                {categoryId === category.id ? '✓' : ''}
              </Text>
            </Pressable>
          ))
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Payment date</Text>
        <TextInput
          style={styles.input}
          value={paidDate}
          onChangeText={setPaidDate}
          placeholder="YYYY-MM-DD"
          autoCapitalize="none"
        />

        <Text style={styles.sectionTitle}>Next due date override</Text>
        <TextInput
          style={styles.input}
          value={nextDueDate}
          onChangeText={setNextDueDate}
          placeholder="YYYY-MM-DD (optional)"
          autoCapitalize="none"
        />
        <Text style={styles.helper}>
          Leave blank to use automatic scheduling. Custom commitments require
          a next due date when an installment is completed.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Notes</Text>
        <TextInput
          style={[styles.input, styles.notesInput]}
          value={notes}
          onChangeText={setNotes}
          placeholder="Add a note (optional)"
          multiline
          textAlignVertical="top"
        />
      </View>

      {statusMessage !== '' && (
        <View
          style={{
            backgroundColor: statusType === 'success' ? '#E8F3EC' : '#FCEAEA',
            padding: 16,
            borderRadius: 12,
            gap: 12,
          }}
        >
          <Text
            style={{
              color: statusType === 'success' ? COLORS.green : '#B42318',
              fontWeight: '700',
            }}
          >
            {statusMessage}
          </Text>

          {statusType === 'success' && (
            <Pressable
              style={styles.button}
              onPress={() => router.back()}
            >
              <Text style={styles.buttonText}>Done</Text>
            </Pressable>
          )}
        </View>
      )}

      <Pressable
        style={[
          styles.button,
          (saving || !accounts.length || !categories.length) &&
            styles.buttonDisabled,
        ]}
        onPress={savePayment}
        disabled={saving || !accounts.length || !categories.length}
      >
        {saving ? (
          <ActivityIndicator color={COLORS.white} />
        ) : (
          <Text style={styles.buttonText}>Confirm Payment</Text>
        )}
      </Pressable>
    </ScrollView>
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
    gap: 16,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.background,
  },
  back: {
    color: COLORS.green,
    fontWeight: '700',
    marginBottom: 8,
  },
  brand: {
    color: COLORS.green,
    fontSize: 14,
    fontWeight: '900',
    letterSpacing: 2,
  },
  heading: {
    color: COLORS.navy,
    fontSize: 28,
    fontWeight: '900',
  },
  subtitle: {
    color: COLORS.muted,
    fontSize: 14,
  },
  summaryCard: {
    backgroundColor: COLORS.navy,
    padding: 22,
    borderRadius: 18,
    gap: 8,
  },
  summaryLabel: {
    color: '#D5DFDC',
    fontSize: 13,
  },
  summaryAmount: {
    color: COLORS.white,
    fontSize: 28,
    fontWeight: '900',
  },
  card: {
    backgroundColor: COLORS.white,
    padding: 18,
    borderRadius: 16,
    gap: 12,
  },
  sectionTitle: {
    color: COLORS.navy,
    fontSize: 16,
    fontWeight: '800',
  },
  amountInput: {
    color: COLORS.navy,
    fontSize: 28,
    fontWeight: '800',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingVertical: 10,
  },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    padding: 13,
    color: COLORS.navy,
    fontSize: 15,
  },
  notesInput: {
    minHeight: 90,
  },
  helper: {
    color: COLORS.muted,
    fontSize: 12,
    lineHeight: 18,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 13,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
  },
  optionSelected: {
    borderColor: COLORS.green,
    backgroundColor: '#EDF4EF',
  },
  optionTitle: {
    color: COLORS.navy,
    fontWeight: '700',
  },
  optionSubtitle: {
    color: COLORS.muted,
    fontSize: 11,
    marginTop: 4,
  },
  optionMark: {
    color: COLORS.green,
    fontWeight: '900',
  },
  button: {
    backgroundColor: COLORS.green,
    padding: 17,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 4,
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  buttonText: {
    color: COLORS.white,
    fontWeight: '900',
    fontSize: 15,
  },
});
