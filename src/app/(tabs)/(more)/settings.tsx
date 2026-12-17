import { RecoveryPanel } from '@/components/recovery-panel';
import { PageHeader, pageScrollProps } from '@/components/page-header';
import { glass, palette as c, type as typography } from '@/constants/theme';
import { GlassScreen, GlassCard } from '@/components/glass';
import Constants from 'expo-constants';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

const details = [
  ['Currency', 'Indian rupee (₹)'],
  ['Data storage', Platform.OS === 'web' ? 'This browser' : 'This device'],
  ['FINASTA version', Constants.expoConfig?.version ?? 'Unavailable'],
];

export default function SettingsScreen() {
  return (
    <GlassScreen tab edges={['left', 'right']}>
      <ScrollView {...pageScrollProps} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <PageHeader leading={<Text accessibilityRole="header" style={typography.heading}>Application information</Text>} />
        <GlassCard style={{ gap: 22 }}>
          {details.map(([name, value]) => (
            <View key={name} style={styles.row}>
              <Text style={styles.name}>{name}</Text>
              <Text selectable style={styles.value}>{value}</Text>
            </View>
          ))}
        </GlassCard>
        <RecoveryPanel />
      </ScrollView>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  content: { ...glass.content, gap: 16 },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
  name: { fontSize: 15, color: c.textSecondary },
  value: { fontSize: 15, fontWeight: '600', color: c.text },
});
