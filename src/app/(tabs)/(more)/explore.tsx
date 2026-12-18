import { PageHeader, pageScrollProps } from '@/components/page-header';
import { Lens } from '@/components/liquid';
import { GlassScreen } from '@/components/glass';
import { palette as c, glass } from '@/constants/theme';
import { Link } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

const tools = [
  { title: 'FINASTA AI', caption: 'Ask about your finances offline', href: '/assistant', icon: 'auto_awesome', sf: 'sparkles' },
  { title: 'Analytics', caption: 'Review income and spending trends', href: '/analytics', icon: 'show_chart', sf: 'chart.xyaxis.line' },
  { title: 'Savings', caption: 'Track goals and contributions', href: '/savings', icon: 'savings', sf: 'target' },
  { title: 'Debts & Receivables', caption: 'Track personal borrowing and lending', href: '/debts', icon: 'people', sf: 'person.2' },
  { title: 'Commitments', caption: 'Manage bills, loans and payments', href: '/commitments', icon: 'event', sf: 'calendar' },
  { title: 'Income plans', caption: 'Compare expected and received income', href: '/income', icon: 'payments', sf: 'banknote' },
  { title: 'Settings', caption: 'Currency, storage and app details', href: '/settings', icon: 'settings', sf: 'gearshape' },
] as const;

export default function MoreScreen() {
  return (
    <GlassScreen tab edges={['top', 'left', 'right']}>
      <ScrollView {...pageScrollProps} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.hero}>
          <Lens layer="balance" />
          <PageHeader leading={<View style={{ gap: 12 }}>
            <Text style={styles.brand}>FINASTA</Text>
            <Text accessibilityRole="header" style={styles.title}>More</Text>
          </View>} />
        </View>
        <View style={styles.card}>
          <Lens layer="trend" />
          {tools.map(({ title, caption, href, icon, sf }, index) => (
            <Link href={href} key={href} asChild>
              <Pressable style={StyleSheet.flatten([styles.row, index > 0 && styles.divider])}>
                <View style={styles.icon}>
                  <SymbolView name={{ ios: sf, android: icon, web: icon }} size={22} tintColor={c.accent} />
                </View>
                <View style={styles.copy}>
                  <Text style={styles.label}>{title}</Text>
                  <Text style={styles.caption}>{caption}</Text>
                </View>
                <SymbolView name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
                  size={20} tintColor={c.textSecondary} />
              </Pressable>
            </Link>
          ))}
        </View>
      </ScrollView>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  content: { ...glass.content, gap: 16, paddingBottom: 40 },
  hero: {
    ...glass.hero,
    padding: 24, gap: 12,
  },
  brand: { fontSize: 12, fontWeight: '700', letterSpacing: 3, color: c.soft },
  title: { fontSize: 36, fontWeight: '600', color: c.text, letterSpacing: -1 },
  card: { ...glass.panel, paddingHorizontal: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 18 },
  divider: { borderTopWidth: 1, borderTopColor: c.border },
  icon: { width: 44, height: 44, borderRadius: 22, backgroundColor: c.backgroundSelected, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, gap: 4 },
  label: { fontSize: 17, color: c.text, fontWeight: '600' },
  caption: { fontSize: 13, lineHeight: 19, color: c.textSecondary },
});
