import * as chatStore from '../intelligence/chat-store';
import { withClearedHistory } from '../intelligence/history';
import Constants from 'expo-constants';
import { openDatabaseAsync, useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { useFocusEffect } from 'expo-router';
import { createContext, useCallback, useContext, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Text, View } from 'react-native';
import { initializeDatabase } from '../core/database';
import { exportBackup, inspectBackup, restoreBackup } from '../core/recovery';
import { Action, ui } from './account-ui';
import { getRandomBytesAsync } from 'expo-crypto';
import { progress, type Mark } from '../core/backup-progress';
import { seal, unseal } from '../core/backup-security';
import { GlassCard, GlassInput } from './glass';
import { available, chooseCopy, writeCopy } from './backup-files';

export const AfterRestore = createContext<() => void>(() => {});
type Preview = Awaited<ReturnType<typeof inspectBackup>> & { name:string; text:string };

async function isolated<T>(work:(scratch:SQLiteDatabase)=>Promise<T>) {
  const scratch = await openDatabaseAsync(':memory:',{useNewConnection:true});
  try {
    await initializeDatabase(scratch);
    return await work(scratch);
  } finally {
    await scratch.closeAsync().catch(() => {});
  }
}

export function RecoveryPanel() {
  const db = useSQLiteContext();
  const reset = useContext(AfterRestore);
  const [preview,setPreview] = useState<Preview>();
  const [notice,setNotice] = useState('');
  const [password,setPassword]=useState('');
  const [confirmation,setConfirmation]=useState('');
  const [busy,setBusy] = useState(false);
  const [timings,setTimings]=useState('');
  const [stage,setStage]=useState('');
  const [replacing,setReplacing]=useState(false);
  const controller=useRef<AbortController | null>(null);
  const lock = useRef(false);
  useFocusEffect(useCallback(()=>()=>{
    setPassword('');
    setConfirmation('');
    controller.current?.abort();
    setPreview(undefined);
  },[]));
  if (!available) return null;
  async function run(task:(mark:Mark)=>Promise<void>,replace=false) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setNotice('');
    const control=replace ? null : new AbortController();
    controller.current=control;
    setReplacing(replace);
    setTimings('');
    const events:string[]=[];
    const mark=progress((name,ms)=>{
      // Once SAF creates a document, finish readback even if the screen blurs.
      if (name==='writing') controller.current=null;
      setStage(name);
      events.push(name+' '+ms+' ms');
    },control?.signal);
    try {
      mark('request');
      await task(mark);
    }
    catch (error) {
      const reason = error instanceof Error ? error.message : '';
      setNotice(/^(Backup |Choose a local|This file exceeds|Backup exceeds|Incomplete, damaged|Could not verify)/.test(reason)
        ? reason : 'Operation canceled or failed. Check file access, storage space and backup compatibility. Reopen FINASTA to check status before retrying.');
    } finally {
      setPassword('');
      setConfirmation('');
      if (Constants.expoConfig?.extra?.backupTimings === true) {
        setTimings(events.join(' · '));
      }
      controller.current=null;
      setReplacing(false);
      lock.current = false;
      setBusy(false);
    }
  }
  async function save(mark:Mark) {
    const version = Constants.expoConfig?.version ?? 'unknown';
    const text = await exportBackup(db,version,mark);
    const meta = await isolated(scratch => inspectBackup(text,scratch,mark));
    const encrypted=await seal(text,password,confirmation,getRandomBytesAsync,mark);
    const message = await writeCopy(encrypted,'FINASTA-' + meta.created.replace(/[:.]/g,'-') + '.json',mark);
    setNotice(message + ' · ' + meta.created + ' · app ' + version + ' · schema v8 · ' + encrypted.length + ' bytes');
  }
  async function select(mark:Mark) {
    mark('select backup');
    const file = await chooseCopy();
    mark('read backup');
    if (!file) return setNotice('No backup selected.');
    const {legacy,text}=await unseal(file.text,password,mark);
    const meta = await isolated(scratch => inspectBackup(text,scratch,mark));
    mark('preview ready');
    setPreview({text,name:(legacy?'Legacy · unencrypted · ':'Encrypted · ')+file.name,...meta});
  }
  return <GlassCard style={{gap:14}}>
    <Text accessibilityRole="header" style={ui.heading}>Backup and restore</Text>
    <Text style={ui.body}>New backups are encrypted. Use at least 12 characters. A lost password cannot be recovered. To restore, enter only the password or leave blank for a trusted legacy file.</Text>
    {preview ? <>
      <Text selectable style={ui.body}>{preview.name} · {preview.created} · app {preview.version} · schema v{preview.schema}</Text>
      <Text style={ui.body}>{preview.accounts} accounts · {preview.transactions} transactions · {preview.transfers} transfers</Text>
      <Text accessibilityRole="alert" style={ui.error}>Restore replaces all current records and settings, including changes since this backup. Saved AI chats are erased before replacement, even if restore fails. Save your current data first. This cannot be undone.</Text>
      <Action light label="Cancel" onPress={() => { setPreview(undefined); setNotice('Restore canceled.'); }} />
      <Action destructive disabled={busy} label="Replace all data" onPress={() => run(async mark => {
        await withClearedHistory(chatStore,()=>isolated(scratch => restoreBackup(db,preview.text,scratch,preview.digest,mark)));
        reset();
      },true)} />
    </> : <>
      <GlassInput editable={!busy} accessibilityLabel="Backup password" placeholder="Backup password" secureTextEntry autoCapitalize="none" autoCorrect={false} maxLength={256} value={password} onChangeText={setPassword} />
      <GlassInput editable={!busy} accessibilityLabel="Confirm backup password" placeholder="Confirm for new backup" secureTextEntry autoCapitalize="none" autoCorrect={false} maxLength={256} value={confirmation} onChangeText={setConfirmation} />
      <Action label="Create backup"  disabled={busy} onPress={() => run(save)} />
      <Action label="Check a backup for restore" light disabled={busy} onPress={() => run(select)} />
    </>}
    {!!notice && <Text selectable accessibilityRole="alert" style={ui.body}>{notice}</Text>}
    {!!timings && <Text selectable style={ui.body}>Elapsed from request · {timings}</Text>}
    {busy && !replacing && <View style={{gap:8}}>
      <ActivityIndicator />
      <Text accessibilityLiveRegion="polite" style={ui.body}>Backup · {stage}…</Text>
      {!['writing','write complete','readback','export complete'].includes(stage) && <Action light label="Cancel at next safe step" onPress={() => {
        controller.current?.abort();
        setStage('canceling');
      }} />}
    </View>}
    <Modal visible={busy && replacing} transparent onRequestClose={() => {}}>
      <View style={{flex:1,alignItems:'center',justifyContent:'center',backgroundColor:'#ffffffed'}}>
        <ActivityIndicator /><Text style={ui.body}>Restoring · {stage}…</Text>
      </View>
    </Modal>
  </GlassCard>;
}
