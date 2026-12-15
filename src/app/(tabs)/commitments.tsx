import { useCallback, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { setCommitmentActive } from '@/core/commitment-management';
import {
  StyleSheet,
  Text,
  View,
  Pressable,
  TextInput,
  ScrollView,
  Alert,
  Platform,
} from 'react-native';

const COLORS = {
  background: '#F5F2EA',
  navy: '#172D40',
  green: '#236B4C',
  muted: '#78847F',
  white: '#FFFFFF',
};

export default function CommitmentsScreen() {
  const db = useSQLiteContext();
  const router = useRouter();

  type Commitment = {
    id: string;
    name: string;
    commitment_type: string;
    amount_paise: number;
    frequency: string;
    next_due_date: string | null;
    remaining_installments: number | null;
    configuration_json: string;
    is_active: number;
  };

  const [commitments, setCommitments] = useState<Commitment[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [type, setType] = useState('emi');
  const [amount, setAmount] = useState('');
  const [frequency, setFrequency] = useState('monthly');
  const [startDate, setStartDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [nextDueDate, setNextDueDate] = useState('');
  const [trackAsLoan, setTrackAsLoan] = useState(false);
  const [principal, setPrincipal] = useState('');
  const [interestRate, setInterestRate] = useState('');
  const [tenure, setTenure] = useState('');
  const [interestMethod, setInterestMethod] = useState<
    'reducing' | 'flat'
  >('reducing');

  const loadCommitments = useCallback(async () => {
    try {
      const rows = await db.getAllAsync<Commitment>(
        `SELECT
          id,
          name,
          commitment_type,
          amount_paise,
          frequency,
          next_due_date,
          remaining_installments,
          configuration_json,
          is_active
        FROM financial_commitments
        ORDER BY is_active DESC, next_due_date ASC`
      );

      setCommitments(rows);
    } catch (error) {
      console.error('Failed to load commitments:', error);
    } finally {
      setLoading(false);
    }
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      loadCommitments();
    }, [loadCommitments])
  );

  const changeCommitmentStatus = (item: Commitment) => {
    const nextActive = item.is_active !== 1;

    const performChange = async () => {
      try {
        await setCommitmentActive(db, item.id, nextActive);
        await loadCommitments();
      } catch (error) {
        console.error('Failed to update commitment status:', error);
        const message = nextActive
          ? 'Could not reactivate this commitment.'
          : 'Could not deactivate this commitment.';

        if (Platform.OS === 'web') {
          window.alert(message);
        } else {
          Alert.alert('Error', message);
        }
      }
    };

    if (nextActive) {
      void performChange();
      return;
    }

    const confirmationMessage =
      'This removes the commitment from the active list. Existing payments and loan details will remain stored. Any outstanding loan balance is unchanged. Continue?';

    if (Platform.OS === 'web') {
      if (window.confirm(confirmationMessage)) {
        void performChange();
      }
      return;
    }

    Alert.alert('Deactivate commitment?', confirmationMessage, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Deactivate',
        style: 'destructive',
        onPress: () => void performChange(),
      },
    ]);
  };

  const saveCommitment = async () => {
    const amountValue = Number(amount);

    if (!name.trim()) {
      Alert.alert('Missing name', 'Enter a commitment name.');
      return;
    }

    if (!Number.isFinite(amountValue) || amountValue <= 0) {
      Alert.alert('Invalid amount', 'Enter a valid amount.');
      return;
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
      Alert.alert('Invalid date', 'Use YYYY-MM-DD for the start date.');
      return;
    }

    if (
      nextDueDate &&
      !/^\d{4}-\d{2}-\d{2}$/.test(nextDueDate)
    ) {
      Alert.alert('Invalid date', 'Use YYYY-MM-DD for the due date.');
      return;
    }

    if (type === 'emi' && trackAsLoan) {
      const principalValue = Number(principal);
      const interestValue = Number(interestRate);
      const tenureValue = Number(tenure);

      if (!Number.isFinite(principalValue) || principalValue <= 0) {
        Alert.alert('Invalid principal', 'Enter a valid loan principal.');
        return;
      }

      if (!Number.isFinite(interestValue) || interestValue < 0) {
        Alert.alert(
          'Invalid interest rate',
          'Enter a valid annual interest rate.'
        );
        return;
      }

      if (!Number.isInteger(tenureValue) || tenureValue <= 0) {
        Alert.alert(
          'Invalid tenure',
          'Enter the loan tenure in whole months.'
        );
        return;
      }
    }

    try {
      const id = `commitment-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 8)}`;

      const isLoan = type === 'emi' && trackAsLoan;
      const principalPaise = isLoan
        ? Math.round(Number(principal) * 100)
        : null;

      const loanConfig = isLoan
        ? {
            loan: {
              principalPaise,
              outstandingPrincipalPaise: principalPaise,
              annualInterestRate: Number(interestRate),
              tenureMonths: Number(tenure),
              interestMethod,
            },
          }
        : {};

      await db.runAsync(
        `INSERT INTO financial_commitments (
          id,
          name,
          commitment_type,
          amount_paise,
          frequency,
          start_date,
          next_due_date,
          total_installments,
          remaining_installments,
          configuration_json,
          is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        id,
        name.trim(),
        type,
        Math.round(amountValue * 100),
        frequency,
        startDate,
        nextDueDate || null,
        isLoan ? Number(tenure) : null,
        isLoan ? Number(tenure) : null,
        JSON.stringify(loanConfig)
      );

      setName('');
      setAmount('');
      setNextDueDate('');
      setTrackAsLoan(false);
      setPrincipal('');
      setInterestRate('');
      setTenure('');
      setInterestMethod('reducing');
      setShowForm(false);

      await loadCommitments();

      if (Platform.OS === 'web') {
        window.alert('Commitment saved successfully!');
      } else {
        Alert.alert('Success', 'Commitment saved successfully!');
      }
    } catch (error) {
      console.error('Failed to save commitment:', error);
      Alert.alert('Error', 'Could not save the commitment.');
    }
  };

  return (
    <ScrollView
      style={styles.scrollView}
      contentContainerStyle={styles.screen}
    >
      <Text style={styles.brand}>FINASTA</Text>
      <Text style={styles.heading}>Commitments</Text>
      <Text style={styles.subtitle}>
        Stay ahead of your financial obligations.
      </Text>

      <Pressable
        style={styles.addButton}
        onPress={() => setShowForm(!showForm)}
      >
        <Text style={styles.addButtonText}>
          {showForm ? 'Cancel' : '+ Add Commitment'}
        </Text>
      </Pressable>

      {showForm && (
        <View style={styles.formCard}>
          <Text style={styles.formTitle}>New Commitment</Text>

          <TextInput
            style={styles.input}
            placeholder="Commitment name"
            value={name}
            onChangeText={setName}
          />

          <TextInput
            style={styles.input}
            placeholder="Amount (₹)"
            keyboardType="decimal-pad"
            value={amount}
            onChangeText={setAmount}
          />

          <Text style={styles.formLabel}>Type</Text>
          <View style={styles.choiceRow}>
            {[
              'emi',
              'rent',
              'credit_card',
              'insurance',
              'subscription',
              'utility',
              'other',
            ].map((item) => (
              <Pressable
                key={item}
                style={[
                  styles.choice,
                  type === item && styles.choiceActive,
                ]}
                onPress={() => setType(item)}
              >
                <Text
                  style={
                    type === item
                      ? styles.choiceTextActive
                      : styles.choiceText
                  }
                >
                  {item.replace('_', ' ')}
                </Text>
              </Pressable>
            ))}
          </View>

          {type === 'emi' && (
            <>
              <Pressable
                style={styles.choiceRow}
                onPress={() => setTrackAsLoan(!trackAsLoan)}
              >
                <Text style={styles.formLabel}>
                  {trackAsLoan ? '☑ Track as a loan' : '☐ Track as a loan'}
                </Text>
              </Pressable>

              {trackAsLoan && (
                <>
                  <TextInput
                    style={styles.input}
                    placeholder="Original loan principal (₹)"
                    keyboardType="decimal-pad"
                    value={principal}
                    onChangeText={setPrincipal}
                  />

                  <TextInput
                    style={styles.input}
                    placeholder="Annual interest rate (%)"
                    keyboardType="decimal-pad"
                    value={interestRate}
                    onChangeText={setInterestRate}
                  />

                  <TextInput
                    style={styles.input}
                    placeholder="Loan tenure (months)"
                    keyboardType="number-pad"
                    value={tenure}
                    onChangeText={setTenure}
                  />

                  <Text style={styles.formLabel}>Interest method</Text>
                  <View style={styles.choiceRow}>
                    <Pressable
                      style={[
                        styles.choice,
                        interestMethod === 'reducing' && styles.choiceActive,
                      ]}
                      onPress={() => setInterestMethod('reducing')}
                    >
                      <Text
                        style={
                          interestMethod === 'reducing'
                            ? styles.choiceTextActive
                            : styles.choiceText
                        }
                      >
                        Reducing balance
                      </Text>
                    </Pressable>

                    <Pressable
                      style={[
                        styles.choice,
                        interestMethod === 'flat' && styles.choiceActive,
                      ]}
                      onPress={() => setInterestMethod('flat')}
                    >
                      <Text
                        style={
                          interestMethod === 'flat'
                            ? styles.choiceTextActive
                            : styles.choiceText
                        }
                      >
                        Flat interest
                      </Text>
                    </Pressable>
                  </View>
                </>
              )}
            </>
          )}

          <Text style={styles.formLabel}>Frequency</Text>
          <View style={styles.choiceRow}>
            {['weekly', 'monthly', 'quarterly', 'yearly', 'one_time'].map(
              (item) => (
                <Pressable
                  key={item}
                  style={[
                    styles.choice,
                    frequency === item && styles.choiceActive,
                  ]}
                  onPress={() => setFrequency(item)}
                >
                  <Text
                    style={
                      frequency === item
                        ? styles.choiceTextActive
                        : styles.choiceText
                    }
                  >
                    {item.replace('_', ' ')}
                  </Text>
                </Pressable>
              )
            )}
          </View>

          <TextInput
            style={styles.input}
            placeholder="Start date (YYYY-MM-DD)"
            value={startDate}
            onChangeText={setStartDate}
          />

          <TextInput
            style={styles.input}
            placeholder="Next due date (YYYY-MM-DD)"
            value={nextDueDate}
            onChangeText={setNextDueDate}
          />

          <Pressable
            style={styles.saveButton}
            onPress={saveCommitment}
          >
            <Text style={styles.saveButtonText}>Save Commitment</Text>
          </Pressable>
        </View>
      )}

      {loading ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyDescription}>
            Loading commitments...
          </Text>
        </View>
      ) : commitments.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>
            No commitments yet
          </Text>
          <Text style={styles.emptyDescription}>
            Add your loans, EMIs and recurring payments to stay on track.
          </Text>
        </View>
      ) : (
        <View style={{ gap: 12 }}>
          {commitments.map((item) => {
            let isLoan = false;

            try {
              const config = JSON.parse(item.configuration_json || '{}');
              isLoan = Boolean(config.loan);
            } catch {
              isLoan = false;
            }

            return (
              <View key={item.id} style={styles.emptyCard}>
                {/* Card information and details navigation */}
                <Pressable
                  onPress={() =>
                    router.push({
                      pathname: '/commitments/[id]',
                      params: { id: item.id },
                    })
                  }
                  style={styles.cardContent}
                >
                  <Text style={styles.emptyTitle}>{item.name}</Text>

                  <Text style={styles.emptyDescription}>
                    {item.commitment_type.replace('_', ' ').toUpperCase()}
                  </Text>

                  <Text style={styles.emptyDescription}>
                    Status: {item.is_active === 1 ? 'Active' : 'Inactive'}
                  </Text>

                  <Text style={styles.amount}>
                    ₹{(item.amount_paise / 100).toLocaleString('en-IN', {
                      minimumFractionDigits: 2,
                    })}
                  </Text>

                  <Text style={styles.emptyDescription}>
                    Frequency: {item.frequency}
                  </Text>

                  <Text style={styles.emptyDescription}>
                    Next due: {item.next_due_date ?? 'Not scheduled'}
                  </Text>

                  {item.remaining_installments !== null && (
                    <Text style={styles.emptyDescription}>
                      Remaining installments: {item.remaining_installments}
                    </Text>
                  )}
                </Pressable>

                {/* Card actions */}
                <View style={styles.cardActions}>
                  <Pressable
                    style={styles.detailsButton}
                    onPress={() =>
                      router.push({
                        pathname: '/commitments/[id]',
                        params: { id: item.id },
                      })
                    }
                  >
                    <Text style={styles.detailsButtonText}>
                      View Details
                    </Text>
                  </Pressable>

                  {isLoan && item.is_active === 1 && (
                    <Pressable
                      style={styles.paymentButton}
                      onPress={() =>
                        router.push(`/commitments/${item.id}/payment`)
                      }
                    >
                      <Text style={styles.paymentButtonText}>
                        Record Payment
                      </Text>
                    </Pressable>
                  )}

                  <Pressable
                    style={styles.statusButton}
                    onPress={() => changeCommitmentStatus(item)}
                  >
                    <Text style={styles.statusButtonText}>
                      {item.is_active === 1 ? 'Deactivate' : 'Reactivate'}
                    </Text>
                  </Pressable>
                </View>
              </View>
            );
          })}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollView: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  screen: {
    flexGrow: 1,
    backgroundColor: COLORS.background,
    padding: 24,
    gap: 12,
  },
  brand: {
    color: COLORS.green,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 2,
  },
  heading: {
    color: COLORS.navy,
    fontSize: 30,
    fontWeight: '800',
  },
  subtitle: {
    color: COLORS.muted,
    fontSize: 14,
  },
  addButton: {
    backgroundColor: COLORS.green,
    padding: 15,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 12,
  },
  addButtonText: {
    color: COLORS.white,
    fontWeight: '800',
  },
  formCard: {
    backgroundColor: COLORS.white,
    borderRadius: 18,
    padding: 18,
    marginTop: 12,
    gap: 12,
  },
  formTitle: {
    color: COLORS.navy,
    fontSize: 19,
    fontWeight: '800',
  },
  input: {
    borderWidth: 1,
    borderColor: '#E1E5E1',
    borderRadius: 10,
    padding: 13,
    color: COLORS.navy,
  },
  formLabel: {
    color: COLORS.navy,
    fontWeight: '700',
  },
  choiceRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  choice: {
    backgroundColor: '#F0F2EF',
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 9,
  },
  choiceActive: {
    backgroundColor: COLORS.green,
  },
  choiceText: {
    color: COLORS.navy,
    textTransform: 'capitalize',
    fontSize: 12,
  },
  choiceTextActive: {
    color: COLORS.white,
    textTransform: 'capitalize',
    fontSize: 12,
    fontWeight: '700',
  },
  saveButton: {
    backgroundColor: COLORS.navy,
    padding: 15,
    borderRadius: 10,
    alignItems: 'center',
  },
  saveButtonText: {
    color: COLORS.white,
    fontWeight: '800',
  },
  amount: {
    color: COLORS.green,
    fontSize: 23,
    fontWeight: '800',
    marginTop: 8,
  },
  emptyCard: {
    backgroundColor: COLORS.white,
    borderRadius: 18,
    padding: 22,
    marginTop: 16,
    gap: 10,
  },
  cardContent: {
    gap: 10,
  },
  cardActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 8,
  },
  detailsButton: {
    flex: 1,
    padding: 13,
    borderRadius: 10,
    alignItems: 'center',
    backgroundColor: '#F0F2EF',
  },
  detailsButtonText: {
    color: COLORS.navy,
    fontWeight: '800',
  },
  paymentButton: {
    flex: 1,
    padding: 13,
    borderRadius: 10,
    alignItems: 'center',
    backgroundColor: COLORS.green,
  },
  paymentButtonText: {
    color: COLORS.white,
    fontWeight: '800',
  },
  statusButton: {
    flex: 1,
    padding: 13,
    borderRadius: 10,
    alignItems: 'center',
    backgroundColor: '#F0F2EF',
  },
  statusButtonText: {
    color: COLORS.navy,
    fontWeight: '800',
  },
  emptyTitle: {
    color: COLORS.navy,
    fontSize: 18,
    fontWeight: '800',
  },
  emptyDescription: {
    color: COLORS.muted,
    fontSize: 14,
    lineHeight: 21,
  },
});
