import { PageHeader, pageScrollProps } from '@/components/page-header';
import { Lens } from '@/components/liquid';
import { palette as c } from '@/constants/theme';
import { GlassScreen, FinancialSummaryCard } from '@/components/glass';
import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { SymbolView } from 'expo-symbols';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { getAccountBalances, getAvailableBalancePaise, type AccountBalance } from '@/core/account-balances';
import { AccountIcon, Action, kinds, money, ReadState, types, ui, useAccountRead } from '@/components/account-ui';
import { AccountSheet } from '@/components/account-sheet';

export default function AccountsScreen() {
  const db = useSQLiteContext();
  const [adding, setAdding] = useState(false);
  const [message, setMessage] = useState('');
  useFocusEffect(useCallback(() => { setMessage(''); }, []));
  const { data, failed, refresh } = useAccountRead(useCallback(async () => {
    const accounts = await getAccountBalances(db);
    // Keep the shared total's overflow check inside the loading error boundary.
    return { accounts, total: getAvailableBalancePaise(accounts) };
  }, [db]));
  const active = data?.accounts.filter(a => !a.archived_at) ?? [];
  const archived = data?.accounts.filter(a => a.archived_at) ?? [];
  const groups: { title: string; items: AccountBalance[] }[] = types.map(type => ({
    title: kinds[type].label, items: active.filter(a => a.type === type),
  }));
  groups.push({ title: 'Archived', items: archived });

  return (
    <GlassScreen tab edges={['top', 'left', 'right']}>
      <ScrollView {...pageScrollProps} contentContainerStyle={ui.page}>
        <PageHeader leading={<Text accessibilityRole="header" style={ui.title}>Accounts</Text>}>
          {!failed && data && <>
            <Action light label="⇄  Transfer" onPress={() => router.push('/transfers')} />
            <Action label="+ Add account" onPress={() => { setMessage(''); setAdding(true); }} />
          </>}
        </PageHeader>
        <Text style={ui.body}>Manage your balances and move money between accounts.</Text>
        {failed || !data ? <ReadState failed={failed} refresh={refresh} /> : <>
          <FinancialSummaryCard>
            <View style={[ui.row, ui.between]}>
              <Text style={[ui.body, ui.white]}>Available balance</Text>
              <Text style={[ui.meta, ui.badge, ui.white]}>{active.length} active {active.length === 1 ? 'account' : 'accounts'}</Text>
            </View>
            <Text style={ui.total} adjustsFontSizeToFit numberOfLines={1}>{money(data.total)}</Text>
            <Text style={[ui.meta, ui.white]}>Cash, bank and wallet balances{archived.some(a => a.type !== 'credit') ? ', including archived accounts' : ''}.</Text>
          </FinancialSummaryCard>
          {!!message && <Text accessibilityLiveRegion="polite" style={ui.success}>{message}</Text>}
          {!data.accounts.length && (
            <View style={[ui.card, ui.center]}>
              <Lens layer="row" />
              <AccountIcon type="wallet" />
              <Text style={ui.heading}>No accounts yet</Text>
              <Text style={[ui.body, s.empty]}>Add a bank account, cash, wallet or credit account to start tracking your money.</Text>
            </View>
          )}
          <View style={s.grid}>
            {groups.filter(group => group.items.length > 0).map(({ title, items }) => (
              <View key={title} style={s.section}>
                <View style={ui.row}>
                  <Text accessibilityRole="header" style={ui.heading}>{title}</Text>
                  <Text style={ui.meta}>{items.length}</Text>
                </View>
                <View style={s.list}>
                  {items.map(account => <AccountCard account={account} key={account.id} />)}
                </View>
              </View>
            ))}
          </View>
        </>}
      </ScrollView>
      {adding && <AccountSheet mode="add" onClose={() => setAdding(false)}
        onSaved={text => { setAdding(false); setMessage(text); refresh(); }} />}
    </GlassScreen>
  );
}

function AccountCard({ account }: { account: AccountBalance }) {
  const { id, name, type, current_balance_paise: balance, archived_at: archived } = account;
  return (
    <Pressable accessibilityRole="button"
      onPress={() => router.push({ pathname: '/accounts/[id]', params: { id } })}
      style={({ pressed }) => [ui.card, pressed && ui.dim]}>
        <Lens layer="row" />
      <View style={ui.row}>
        <AccountIcon type={type} />
        <View style={[ui.flex, ui.group]}>
          <Text style={ui.name}>{name}</Text>
          <Text style={ui.meta}>{kinds[type].label} · {archived ? 'Archived' : 'Active'}</Text>
        </View>
        <SymbolView name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
          size={20} tintColor={c.textSecondary} />
      </View>
      <View style={[ui.row, ui.between, s.rule]}>
        <Text style={ui.meta}>{type === 'credit' ? ((account.liability_paise??0)<0?'Issuer credit':'Outstanding') : 'Current balance'}</Text>
        <Text style={ui.heading}>{money(type==='credit' ? account.liability_paise==null ? null : Math.abs(account.liability_paise) : balance)}</Text>
      </View>
      {balance === null && <Text style={ui.meta}>Reference opening · {money(account.opening_balance_paise)}</Text>}
    </Pressable>
  );
}

const s = StyleSheet.create({
  section: { gap: 10, flexBasis: 310, flexGrow: 1, flexShrink: 1, maxWidth: '100%' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  list: { gap: 12 },
  rule: { borderTopWidth: 1, borderTopColor: c.border, paddingTop: 12, marginTop: 4 },
  empty: { textAlign: 'center', maxWidth: 320 },
});
