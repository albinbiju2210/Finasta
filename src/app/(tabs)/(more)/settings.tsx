import { useCallback, useState } from 'react';
import { useSQLiteContext } from 'expo-sqlite';
import { GlassChoice , GlassScreen, GlassCard } from '@/components/glass';
import { useAccountRead, ui } from '@/components/account-ui';
import { preferredAccount, setPreferredAccount } from '@/core/preferences';
import { CURRENT_SCHEMA_VERSION } from '@/core/database';
import { RecoveryPanel } from '@/components/recovery-panel';
import { PageHeader, pageScrollProps } from '@/components/page-header';
import { glass, palette as c, type as typography } from '@/constants/theme';
import Constants from 'expo-constants';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

const details = [
  ['Format','Indian grouping · dates YYYY-MM-DD in forms'],
  ['Appearance','Light'],
  ['Database','SQLite · v'+CURRENT_SCHEMA_VERSION],
  ['Currency', 'Indian rupee (₹)'],
  ['Data storage', Platform.OS === 'web' ? 'This browser' : 'This device'],
  ['FINASTA version', Constants.expoConfig?.version ?? 'Unavailable'],
];

export default function SettingsScreen() {
  const db=useSQLiteContext();
  const [error,warn]=useState('');
  const {data,failed,refresh}=useAccountRead(useCallback(async()=>({
    current:await preferredAccount(db),
    accounts:await db.getAllAsync<{id:string;name:string}>("SELECT id,name FROM accounts WHERE archived_at IS NULL AND type!='credit' ORDER BY name")
  }),[db]));
  async function choose(id:string){
    try{await setPreferredAccount(db,id);warn('');refresh();}
    catch{warn('Account unavailable. Refresh Settings.');}
  }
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
        <GlassCard style={ui.group}>
          <Text style={ui.heading}>Default account</Text>
          <Text style={ui.body}>Preselect an account for new Activity entries. You can change it before saving.</Text>
          {data&&<View style={ui.row}>{[{id:'',name:'Ask each time'},...data.accounts].map(a=>
            <GlassChoice key={a.id} label={a.name} selected={data.current===a.id} onPress={()=>choose(a.id)}/>)}</View>}
          {(failed||!!error)&&<Text style={ui.error}>{error||'Could not read preferences.'}</Text>}
        </GlassCard>
        <GlassCard style={ui.group}>
          <Text style={ui.heading}>Privacy and storage</Text>
          <Text style={ui.body}>Records stay on this device. No cloud sync or device notifications. Clearing app or browser storage can erase your records.</Text>
          <Text style={ui.meta}>Keep an encrypted backup separately before replacing data. Analytics CSV files are unencrypted summaries.</Text>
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
