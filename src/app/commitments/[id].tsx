import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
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
  is_active: number;
};

export default function CommitmentDetailsScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();

  const [commitment, setCommitment] = useState<Commitment | null>(null);
  const [loading, setLoading] = useState(true);

  const loadCommitment = useCallback(async () => {
    try {
      const result = await db.getFirstAsync<Commitment>(
        `SELECT *
         FROM financial_commitments
         WHERE id = ?`,
        id
      );
      setCommitment(result ?? null);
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

  return (
    <View style={styles.screen}>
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
    </View>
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
