import { PageHeader, pageScrollProps } from '@/components/page-header';
import { GlassGroup } from '@/components/glass-motion';
import { Lens } from '@/components/liquid';
import { palette as c } from '@/constants/theme';
import { GlassScreen, GlassChoice, FinancialSummaryCard } from '@/components/glass';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { getAccountBalances } from '@/core/account-balances';
import { getAccountTransactionHistory } from '@/core/account-history';
import { getAccountTransferHistory, type AccountTransfer } from '@/core/account-transfers';
import { AccountIcon, Action, kinds, money, ReadState, ui, useAccountRead } from '@/components/account-ui';
import { CardPanel } from '@/components/card-panel';
import { AccountSheet } from '@/components/account-sheet';

function transferStatus(item: AccountTransfer) {
  if (item.status === 'posted') return item.supersedes_transfer_id ? 'Posted correction' : 'Posted';
  return item.superseded_by_transfer_id ? 'Voided · replaced by a correction' : 'Voided';
}

export default function AccountDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Details key={id} id={id} />;
}

function Details({ id }: { id: string }) {
  const db = useSQLiteContext();
  const [mode, setMode] = useState<'rename' | 'archive'>();
  const [message, setMessage] = useState('');
  useFocusEffect(useCallback(() => { setMessage(''); }, []));
  const [showTransfers, setShowTransfers] = useState(false);
  const { data, failed, refresh } = useAccountRead(useCallback(async () => {
    const [accounts, transactions, transfers] = await Promise.all([
      getAccountBalances(db), getAccountTransactionHistory(db, id), getAccountTransferHistory(db, id),
    ]);
    return { account: accounts.find(a => a.id === id), transactions, transfers };
  }, [db, id]));
  const account = data?.account;

  return (
    <GlassScreen>
      <ScrollView {...pageScrollProps} contentContainerStyle={ui.page}>
        <PageHeader leading={<Action light label="‹ Accounts" onPress={() => router.canGoBack() ? router.back() : router.replace('/accounts')} />}>
          {account && !failed && <Action label="Edit account" onPress={() => setMode('rename')} />}
        </PageHeader>
        {failed || !data ? <ReadState failed={failed} refresh={refresh} /> : !account ? (
          <Text style={ui.body}>Account not found.</Text>
        ) : <>
          <View style={ui.row}>
            <AccountIcon type={account.type} />
            <View style={[ui.flex, ui.group]}>
              <Text accessibilityRole="header" style={ui.title}>{account.name}</Text>
              <Text style={ui.body}>{kinds[account.type].label} · {account.archived_at ? 'Archived' : 'Active'}</Text>
            </View>
          </View>
          <FinancialSummaryCard>
            <Text style={[ui.body, ui.white]}>{account.type === 'credit' ? ((account.liability_paise??0)<0?'Issuer credit':'Credit outstanding') : 'Current balance'}</Text>
            <Text style={ui.total} numberOfLines={1} adjustsFontSizeToFit>{money(account.type==='credit' ? account.liability_paise==null ? null : Math.abs(account.liability_paise) : account.current_balance_paise)}</Text>
            <Text style={[ui.body, ui.white]}>{account.type==='credit'?'Reference opening':'Opening balance'} · {money(account.opening_balance_paise)}</Text>
            {account.type === 'credit' && <Text style={[ui.meta, ui.white]}>Credit is excluded from available funds.</Text>}
          </FinancialSummaryCard>
          {account.type==='credit' && <CardPanel card={id} archived={!!account.archived_at} onChange={refresh}/>}
          {account.archived_at && <Text style={ui.body}>Archived on {account.archived_at.slice(0, 10)}. History is retained and new activity is blocked.</Text>}
          <View style={ui.row}>
            {!account.archived_at && account.type !== 'credit' && (
              <Action label="Transfer" onPress={() => router.push({ pathname: '/transfers', params: { from: id } })} />
            )}
            <Action light label={account.archived_at ? 'Unarchive account' : 'Archive account'} onPress={() => setMode('archive')} />
          </View>
          {!!message && <Text style={ui.success} accessibilityLiveRegion="polite">{message}</Text>}
          <Text style={ui.heading} accessibilityRole="header">History</Text>
          <GlassGroup style={ui.row}>
            <GlassChoice label={`Transactions (${data.transactions.length})`} selected={!showTransfers} onPress={() => setShowTransfers(false)} />
            <GlassChoice label={`Transfers (${data.transfers.length})`} selected={showTransfers} onPress={() => setShowTransfers(true)} />
          </GlassGroup>
          {showTransfers ? <>
            {!data.transfers.length && <Text style={ui.body}>No transfers for this account.</Text>}
            {data.transfers.map(item => {
              const incoming = item.destination_account_id === id;
              return (
                <Pressable key={item.id} accessibilityRole="button"
                  style={({ pressed }) => [ui.card, pressed && ui.dim]}
                  onPress={() => router.push({ pathname: '/transfer-details/[id]', params: { id: item.id } })}>
                  <Lens layer="row" />
                  <View style={[ui.row, ui.between]}>
                    <Text style={ui.name}>{incoming ? 'From ' + item.source_account_name : 'To ' + item.destination_account_name}</Text>
                    <Text style={ui.heading}>{money(item.amount_paise)} ›</Text>
                  </View>
                  <Text style={ui.body}>{item.occurred_at.slice(0, 10)} · {item.description}</Text>
                  <Text style={ui.meta}>{transferStatus(item)}</Text>
                </Pressable>
              );
            })}
          </> : <>
            {!data.transactions.length && <Text style={ui.body}>No transactions for this account. Transfers appear separately.</Text>}
            {data.transactions.map(item => (
              <View key={item.id} style={ui.card}>
                <Lens layer="row" />
                <View style={[ui.row, ui.between]}>
                  <Text style={ui.name}>{item.description}</Text>
                  <Text style={[ui.heading, { color: item.type === 'income' ? c.success : c.danger }]}>{item.type === 'income' ? '+' : '−'}{money(item.amount_paise)}</Text>
                </View>
                <Text style={ui.body}>{item.occurred_at.slice(0, 10)} · {item.card_label ?? item.personal_label ?? (item.type === 'income' ? 'Income' : 'Expense')}
                  {item.category_name ? ' · ' + item.category_name : ''}</Text>
                {!!item.personal_label && <Text style={ui.meta}>Principal {money(item.principal!)} · Interest {money(item.interest!)}</Text>}
                {!!item.is_commitment_payment && <Text style={ui.meta}>Linked commitment payment</Text>}
              </View>
            ))}
          </>}
        </>}
      </ScrollView>
      {mode && account && <AccountSheet mode={mode} account={account} onClose={() => setMode(undefined)}
        onSaved={text => { setMode(undefined); setMessage(text); refresh(); }} />}
    </GlassScreen>
  );
}
