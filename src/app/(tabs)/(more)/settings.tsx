import { palette as c, type as typography } from '@/constants/theme';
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
    <GlassScreen tab edges={[]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={typography.heading}>Application information</Text>
        <GlassCard style={{ gap: 22 }}>
          {details.map(([name, value]) => (
            <View key={name} style={styles.row}>
              <Text style={styles.name}>{name}</Text>
              <Text selectable style={styles.value}>{value}</Text>
            </View>
          ))}
        </GlassCard>
      </ScrollView>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: 800, alignSelf: 'center', padding: 16, gap: 16 },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
  name: { fontSize: 15, color: c.textSecondary },
  value: { fontSize: 15, fontWeight: '600', color: c.text },
});
