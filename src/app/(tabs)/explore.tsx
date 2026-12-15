import { Link } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '@/hooks/use-theme';

const MODULES = [
  { title: 'Financial analytics', description: 'Income, expenses, budgets, savings, and loan summaries.', href: '/analytics' },
  { title: 'Income planning', description: 'Expected sources, actual receipts, and income targets.', href: '/income' },
  { title: 'Transfers', description: 'Review and move money between your accounts.', href: '/transfers' },
  { title: 'Budgets', description: 'Plan categories, track periods, and review history.', href: '/(tabs)/budgets' },
  { title: 'Commitments', description: 'Review upcoming bills, loans, and recorded payments.', href: '/(tabs)/commitments' },
  { title: 'Savings goals', description: 'Track contribution history and progress toward goals.', href: '/(tabs)/savings' },
] as const;

export default function ExploreScreen() {
  const theme = useTheme();
  const styles = createStyles(theme);
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.eyebrow}>FINASTA</Text>
      <Text style={styles.title}>Explore</Text>
      <Text style={styles.subtitle}>Your financial tools, reports, and plans.</Text>
      <View style={styles.modules}>
        {MODULES.map((module) => (
          <Link key={module.href} href={module.href} asChild>
            <Pressable accessibilityRole="button" style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
              <View style={styles.cardCopy}>
                <Text style={styles.cardTitle}>{module.title}</Text>
                <Text style={styles.cardDescription}>{module.description}</Text>
              </View>
              <Text style={styles.arrow}>›</Text>
            </Pressable>
          </Link>
        ))}
      </View>
    </ScrollView>
  );
}

function createStyles(theme: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.background },
    content: { width: '100%', maxWidth: 900, alignSelf: 'center', padding: 22, paddingBottom: 48, gap: 10 },
    eyebrow: { color: theme.primary, fontSize: 11, fontWeight: '800', letterSpacing: 3, marginTop: 12 },
    title: { color: theme.text, fontSize: 30, fontWeight: '700' },
    subtitle: { color: theme.textSecondary, fontSize: 14, marginBottom: 8 },
    modules: { gap: 10 },
    card: { flexDirection: 'row', alignItems: 'center', backgroundColor: theme.card, borderColor: theme.border, borderWidth: 1, borderRadius: 16, padding: 17, gap: 14 },
    cardCopy: { flex: 1, gap: 5 },
    cardTitle: { color: theme.text, fontSize: 16, fontWeight: '700' },
    cardDescription: { color: theme.textSecondary, fontSize: 13, lineHeight: 19 },
    arrow: { color: theme.primary, fontSize: 28, fontWeight: '500' },
    pressed: { opacity: 0.72 },
  });
}
