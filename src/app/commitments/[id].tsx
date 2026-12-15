import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  useFocusEffect,
  useLocalSearchParams,
  useRouter,
} from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { generateLoanSchedule } from '@/core/loan-schedule';
import {
  listCommitmentPaymentHistory,
  type CommitmentPaymentHistoryRow,
} from '@/core/commitment-payment-history';

const COLORS = {
  background: '#F5F2EA',
  navy: '#172D40',
  green: '#236B4C',
  muted: '#78847F',
  white: '#FFFFFF',
};

type Commitment = {
  id: string;
  name: string;
  description: string | null;
  commitment_type: string;
  amount_paise: number;
  frequency: string;
  start_date: string;
  next_due_date: string | null;
  end_date: string | null;
  total_installments: number | null;
  remaining_installments: number | null;
  configuration_json: string;
  is_active: number;
};

type LoanConfiguration = {
  loan?: {
    principalPaise: number;
    outstandingPrincipalPaise: number;
    annualInterestRate: number;
    tenureMonths: number;
    interestMethod: 'reducing' | 'flat';
  };
};

export default function CommitmentDetailsScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();

  const [commitment, setCommitment] = useState<Commitment | null>(null);
  const [paymentHistory, setPaymentHistory] = useState<CommitmentPaymentHistoryRow[]>([]);
  const [loading, setLoading] = useState(true);

  const loadCommitment = useCallback(async () => {
    try {
      const [result, payments] = await Promise.all([
        db.getFirstAsync<Commitment>(
          `SELECT *
           FROM financial_commitments
           WHERE id = ?`,
          id
        ),
        listCommitmentPaymentHistory(db, id),
      ]);
      setCommitment(result ?? null);
      setPaymentHistory(payments);
    } catch (error) {
      console.error('Failed to load commitment details:', error);
    } finally {
      setLoading(false);
    }
  }, [db, id]);

  useFocusEffect(
    useCallback(() => {
      loadCommitment();
    }, [loadCommitment])
  );

  const formatAmount = (paise: number) =>
    `₹${(paise / 100).toLocaleString('en-IN', {
      minimumFractionDigits: 2,
    })}`;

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
        <Pressable onPress={() => router.back()} style={styles.button}>
          <Text style={styles.buttonText}>Go Back</Text>
        </Pressable>
      </View>
    );
  }

  const loanConfiguration: LoanConfiguration =
    JSON.parse(commitment.configuration_json || '{}');

  const loan = loanConfiguration.loan;

  console.log('Commitment:', commitment.name);
  console.log('Active:', commitment.is_active);
  console.log('Configuration:', commitment.configuration_json);
  console.log('Loan:', loan);

  const loanSchedule = loan
    ? generateLoanSchedule({
        principalPaise: loan.principalPaise,
        annualInterestRate: loan.annualInterestRate,
        tenureMonths: loan.tenureMonths,
        interestMethod: loan.interestMethod,
      })
    : [];

  const totalInterestPaise = loanSchedule.reduce(
    (total, row) => total + row.interestPaise,
    0
  );

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.scrollContent}
    >
      <Pressable onPress={() => router.back()}>
        <Text style={styles.back}>← Back to commitments</Text>
      </Pressable>

      <Text style={styles.brand}>FINASTA</Text>
      <Text style={styles.heading}>{commitment.name}</Text>
      <Text style={styles.subtitle}>
        {commitment.commitment_type.replace('_', ' ').toUpperCase()}
      </Text>

      <View style={styles.amountCard}>
        <Text style={styles.cardLabel}>Payment amount</Text>
        <Text style={styles.amount}>
          {formatAmount(commitment.amount_paise)}
        </Text>
        <Text style={styles.frequency}>
          {commitment.frequency.replace('_', ' ')}
        </Text>
      </View>

      {loan && (
        <View style={styles.detailsCard}>
          <Text style={styles.sectionTitle}>Loan summary</Text>

          <DetailRow
            label="Original principal"
            value={formatAmount(loan.principalPaise)}
          />
          <DetailRow
            label="Outstanding principal"
            value={formatAmount(loan.outstandingPrincipalPaise)}
          />
          <DetailRow
            label="Annual interest rate"
            value={`${loan.annualInterestRate}%`}
          />
          <DetailRow
            label="Interest method"
            value={
              loan.interestMethod === 'reducing'
                ? 'Reducing balance'
                : 'Flat interest'
            }
          />
          <DetailRow
            label="Loan tenure"
            value={`${loan.tenureMonths} months`}
          />
          <DetailRow
            label="Calculated total interest"
            value={formatAmount(totalInterestPaise)}
          />
        </View>
      )}

      {loan && (
        <View style={styles.detailsCard}>
          <Text style={styles.sectionTitle}>
            Repayment schedule
          </Text>

          {loanSchedule.map((row) => (
            <View key={row.installment} style={styles.scheduleRow}>
              <Text style={styles.scheduleTitle}>
                Installment {row.installment}
              </Text>

              <DetailRow
                label="EMI"
                value={formatAmount(row.emiPaise)}
              />
              <DetailRow
                label="Principal paid"
                value={formatAmount(row.principalPaidPaise)}
              />
              <DetailRow
                label="Interest"
                value={formatAmount(row.interestPaise)}
              />
              <DetailRow
                label="Outstanding"
                value={formatAmount(row.closingPrincipalPaise)}
              />
            </View>
          ))}
        </View>
      )}

      {loan && commitment.is_active === 1 && (
        <Pressable
          style={styles.button}
          onPress={() =>
            router.push(`/commitments/${commitment.id}/payment`)
          }
        >
          <Text style={styles.buttonText}>Record Payment</Text>
        </Pressable>
      )}

      <View style={styles.detailsCard}>
        <Text style={styles.sectionTitle}>Payment history</Text>
        {paymentHistory.length === 0 ? (
          <Text style={styles.historyEmpty}>No payments recorded yet.</Text>
        ) : (
          paymentHistory.map((payment) => (
            <View key={payment.id} style={styles.scheduleRow}>
              <View style={styles.detailRow}>
                <Text style={styles.scheduleTitle}>
                  {payment.installment_number
                    ? `Installment ${payment.installment_number}`
                    : 'Payment'}
                </Text>
                <Text style={styles.detailValue}>
                  {formatAmount(payment.amount_paise)}
                </Text>
              </View>
              <DetailRow label="Paid on" value={payment.paid_at} />
              {payment.due_date ? (
                <DetailRow label="Due date" value={payment.due_date} />
              ) : null}
              {payment.installment_number ? (
                <>
                  <DetailRow
                    label="Interest paid"
                    value={formatAmount(payment.interest_paid_paise)}
                  />
                  <DetailRow
                    label="Principal paid"
                    value={formatAmount(payment.principal_paid_paise)}
                  />
                </>
              ) : null}
              {payment.unapplied_paise > 0 ? (
                <>
                  <DetailRow
                    label="Unapplied when recorded"
                    value={formatAmount(payment.unapplied_paise)}
                  />
                  {payment.manually_allocated_paise > 0 ? (
                    <DetailRow
                      label="Allocated later"
                      value={formatAmount(payment.manually_allocated_paise)}
                    />
                  ) : null}
                  <DetailRow
                    label="Still unallocated"
                    value={formatAmount(
                      Math.max(
                        0,
                        payment.unapplied_paise - payment.manually_allocated_paise
                      )
                    )}
                  />
                </>
              ) : null}
              {payment.notes ? (
                <DetailRow label="Notes" value={payment.notes} />
              ) : null}
            </View>
          ))
        )}
      </View>

      <View style={styles.detailsCard}>
        <Text style={styles.sectionTitle}>Commitment details</Text>

        <DetailRow label="Start date" value={commitment.start_date} />
        <DetailRow
          label="Next due date"
          value={commitment.next_due_date ?? 'Not scheduled'}
        />
        <DetailRow
          label="End date"
          value={commitment.end_date ?? 'Not specified'}
        />
        <DetailRow
          label="Total installments"
          value={commitment.total_installments?.toString() ?? 'Not specified'}
        />
        <DetailRow
          label="Remaining installments"
          value={commitment.remaining_installments?.toString() ?? 'Not specified'}
        />
        <DetailRow
          label="Status"
          value={commitment.is_active ? 'Active' : 'Inactive'}
        />
      </View>
    </ScrollView>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.background,
    padding: 24,
    gap: 12,
  },
  scrollContent: {
    flexGrow: 1,
    paddingBottom: 30,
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
    marginBottom: 12,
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
    fontSize: 13,
  },
  amountCard: {
    backgroundColor: COLORS.navy,
    padding: 22,
    borderRadius: 18,
    marginTop: 12,
    gap: 8,
  },
  cardLabel: {
    color: '#D5DFDC',
    fontSize: 13,
  },
  amount: {
    color: COLORS.white,
    fontSize: 30,
    fontWeight: '900',
  },
  frequency: {
    color: '#D5DFDC',
    textTransform: 'capitalize',
  },
  detailsCard: {
    backgroundColor: COLORS.white,
    padding: 20,
    borderRadius: 18,
    gap: 16,
  },
  sectionTitle: {
    color: COLORS.navy,
    fontSize: 18,
    fontWeight: '800',
  },
  scheduleRow: {
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E5E0',
    gap: 10,
  },
  scheduleTitle: {
    color: COLORS.green,
    fontSize: 15,
    fontWeight: '800',
  },
  historyEmpty: {
    color: COLORS.muted,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  detailLabel: {
    color: COLORS.muted,
    flex: 1,
  },
  detailValue: {
    color: COLORS.navy,
    fontWeight: '700',
    flex: 1,
    textAlign: 'right',
  },
  button: {
    backgroundColor: COLORS.green,
    padding: 14,
    borderRadius: 10,
    alignItems: 'center',
  },
  buttonText: {
    color: COLORS.white,
    fontWeight: '800',
  },
});
