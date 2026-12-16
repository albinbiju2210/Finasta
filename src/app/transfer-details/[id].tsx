import { Lens } from '@/components/liquid';
import { GlassScreen } from '@/components/glass';
import { palette as c, glass, type as typography } from '@/constants/theme';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { getAccountTransfer, type AccountTransfer } from '@/core/account-transfers';

const LINK = c.accent;
const NAVY = c.text;
const MUTED = c.textSecondary;
const formatRupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function statusLabel(transfer: AccountTransfer): string {
  if (transfer.status === 'posted') return transfer.supersedes_transfer_id ? 'Posted correction' : 'Posted';
  return transfer.superseded_by_transfer_id ? 'Voided · corrected' : 'Voided';
}

export default function TransferDetailsScreen() {
  const database = useSQLiteContext();
  const { id } = useLocalSearchParams<{ id: string }>();
  const transferId = typeof id === 'string' ? id : '';
  const [transfer, setTransfer] = useState<AccountTransfer | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    if (!transferId) {
      setError('This transfer could not be found.');
      setLoading(false);
      return;
    }
    try {
      const result = await getAccountTransfer(database, transferId);
      setTransfer(result);
      setError(result ? '' : 'This transfer could not be found.');
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load this transfer.');
    } finally {
      setLoading(false);
    }
  }, [database, transferId]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.backButton}><Text style={styles.backText}>‹ Back</Text></Pressable>
        {loading ? <ActivityIndicator color={LINK} size="large" /> : error ? <Text style={styles.title}>{error}</Text> : transfer ? (
          <>
            <Text style={styles.brand}>FINASTA · TRANSFER</Text>
            <Text style={styles.title}>{formatRupees(transfer.amount_paise)}</Text>
            <Text style={styles.subtitle}>{statusLabel(transfer)}</Text>
            <View style={styles.card}>
              <Lens layer="trend" />
              <Detail label="Date" value={transfer.occurred_at.slice(0, 10)} />
              <Detail label="From" value={transfer.source_account_name} />
              <Detail label="To" value={transfer.destination_account_name} />
              <Detail label="Description" value={transfer.description} />
              {transfer.notes ? <Detail label="Notes" value={transfer.notes} /> : null}
              {transfer.voided_at ? <Detail label="Voided at" value={transfer.voided_at.replace('T', ' ').slice(0, 19)} /> : null}
            </View>
            {transfer.supersedes_transfer_id ? (
              <RelatedTransfer label="Corrects transfer" transferId={transfer.supersedes_transfer_id} />
            ) : null}
            {transfer.superseded_by_transfer_id ? (
              <RelatedTransfer label="Correction record" transferId={transfer.superseded_by_transfer_id} />
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </GlassScreen>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return <View style={styles.detail}><Text style={styles.label}>{label}</Text><Text style={styles.value}>{value}</Text></View>;
}

function RelatedTransfer({ label, transferId }: { label: string; transferId: string }) {
  return <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/transfer-details/[id]', params: { id: transferId } } as unknown as import('expo-router').Href)} style={styles.related}><Lens layer="row" /><Text style={styles.relatedLabel}>{label}</Text><Text style={styles.relatedText}>View linked history record ›</Text></Pressable>;
}

const styles = StyleSheet.create({
  content: { padding: 24, paddingBottom: 48, width: '100%', maxWidth: 700, alignSelf: 'center' },
  backButton: { alignSelf: 'flex-start', paddingVertical: 8, paddingRight: 12, marginBottom: 18 },
  backText: { color: LINK, fontWeight: '700', fontSize: 15 },
  brand: { color: LINK, fontSize: 12, fontWeight: '600', letterSpacing: 2.5, marginBottom: 10 },
  title: { color: NAVY, fontSize: 29, fontWeight: '700' },
  subtitle: { color: MUTED, fontSize: 14, marginTop: 7 },
  card: { ...glass.panel, padding: 19, marginTop: 23 },
  detail: { borderBottomWidth: 1, borderBottomColor: c.border, paddingVertical: 13 },
  label: { color: MUTED, fontSize: 12, marginBottom: 5 },
  value: { ...typography.number, color: NAVY, fontSize: 15, fontWeight: '600' },
  related: { ...glass.card, padding: 16, marginTop: 13 },
  relatedLabel: { color: NAVY, fontWeight: '700' },
  relatedText: { color: LINK, fontWeight: '600', marginTop: 6 },
});
