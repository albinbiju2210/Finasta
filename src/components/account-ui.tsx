import { Lens } from '@/components/liquid';
import { palette as c, glass, type as typography } from '@/constants/theme';
import { GlassButton as Action } from './glass';
import { useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import type { AccountBalance } from '@/core/account-balances';

export const kinds = {
  bank: { label: 'Bank', icon: 'account_balance', sf: 'building.columns', tint: c.backgroundSelected },
  cash: { label: 'Cash', icon: 'payments', sf: 'banknote', tint: c.elevated },
  wallet: { label: 'Wallet', icon: 'account_balance_wallet', sf: 'wallet.bifold', tint: c.wallet },
  credit: { label: 'Credit', icon: 'credit_card', sf: 'creditcard', tint: c.credit },
} as const;
export const types = Object.keys(kinds) as AccountBalance['type'][];

const integers=new Intl.NumberFormat('en-IN');
export function money(paise: number | null) {
  if (paise === null) return 'Unknown';
  const digits = String(Math.abs(paise)).padStart(3, '0');
  return `${paise < 0 ? '−' : ''}₹${integers.format(Number(digits.slice(0, -2)))}.${digits.slice(-2)}`;
}

export function AccountIcon({ type }: Pick<AccountBalance, 'type'>) {
  const { tint, icon, sf } = kinds[type];
  return (
    <View style={[ui.icon, { backgroundColor: tint }]}>
      <SymbolView name={{ ios: sf, android: icon, web: icon }} size={22} tintColor={c.soft} />
    </View>
  );
}

export { Action };

// Ignore delayed responses after leaving a route or starting a fresh read.
export function useAccountRead<T>(read: () => Promise<T>) {
  const [data, setData] = useState<T>();
  const [failed, setFailed] = useState(false);
  const request = useRef(0);
  const refresh = useCallback(() => {
    const ticket = ++request.current;
    setFailed(false);
    read().then(result => {
      if (ticket === request.current) setData(result);
    }).catch(() => {
      if (ticket === request.current) setFailed(true);
    });
  }, [read]);

  useFocusEffect(useCallback(() => {
    refresh();
    return () => { request.current++; };
  }, [refresh]));
  return { data, failed, refresh };
}

export function ReadState({ failed, refresh }: { failed: boolean; refresh: () => void }) {
  return (
    <View style={[ui.card, ui.center]}>
      <Lens layer="row" />
      {failed ? <>
        <Text accessibilityRole="alert" style={ui.body}>Couldn’t load account information.</Text>
        <Action label="Try again" onPress={refresh} />
      </> : <ActivityIndicator accessibilityLabel="Loading accounts" color={c.primary} />}
    </View>
  );
}

export const ui = StyleSheet.create({
  screen: { ...glass.screen },
  page: { ...glass.content, gap: 18 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'center' },
  between: { justifyContent: 'space-between' },
  center: { alignItems: 'center', paddingVertical: 32 },
  flex: { flex: 1, minWidth: 0 },
  group: { gap: 6 },
  title: typography.title,
  heading: typography.heading,
  name: { ...typography.number, fontSize: 16, fontWeight: '600', color: c.text },
  body: typography.body,
  meta: typography.meta,
  white: { color: c.text },
  total: typography.balance,
  badge: { backgroundColor: c.highlight, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 24 },
  card: { ...glass.card, padding: 18, gap: 10 },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  action: glass.button,
  light: glass.secondary,
  ink: { color: c.text },
  actionLabel: { fontSize: 14, fontWeight: '600', color: c.primaryForeground },
  dim: { opacity: 0.65 },
  success: { color: c.success, backgroundColor: c.successMuted, padding: 12, borderRadius: 14, fontSize: 14 },
  error: { color: c.danger, fontSize: 14, lineHeight: 20 },
});
