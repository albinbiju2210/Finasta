import { useImperativeHandle, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Platform, ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Action, money, ui } from '@/components/account-ui';
import { FinancialSummaryCard, GlassCard, GlassChoice, GlassInput, GlassScreen } from '@/components/glass';
import { PageHeader, pageScrollProps } from '@/components/page-header';
import { palette } from '@/constants/theme';
import { cloud, localAssistant, type WindowName } from '@/intelligence/assistant';
import { createSession, type Proposal } from '@/intelligence/session';
import { questions } from '@/intelligence/context';
import { empty, update, type Turn } from '@/intelligence/conversation';
import type { Insight } from '@/intelligence/insights';
import { readHistory,storeHistory } from '@/intelligence/chat-store';
import {getRandomBytesAsync} from 'expo-crypto';
import {protectChats,storageKind,unlockChats} from '@/intelligence/protected-chats';
import { eraseHistory,recover } from '@/intelligence/history';
import { windows } from '@/intelligence/period';

const sources = {flow:'Analytics',accounts:'Accounts',personal:'Debts & Receivables',
  loans:'Loans',savings:'Savings',upcoming:'Commitments',budgets:'Budgets'};
const times=new Intl.DateTimeFormat('en-IN',{hour:'2-digit',minute:'2-digit'});
const stamp = (time:number) => times.format(time);

function Cards({items}:{items:Insight[]}) {
  return <>{items.map(({title,description,period,values,source,priority},i)=>
    <GlassCard key={i}>
      <Text style={ui.meta}>{sources[source]} · {period.from===period.to?'As of '+period.from:period.from+' – '+period.to}</Text>
      <Text style={[ui.heading,priority==='attention' && {color:palette.danger}]}>{title}</Text>
      {Object.entries(values).map(([label,value])=><View key={label} style={[ui.row,ui.between]}>
        <Text style={ui.body}>{label}</Text>
        <Text style={[ui.name,{maxWidth:'100%'}]}>{money(value)}</Text>
      </View>)}
      <Text style={ui.meta}>{description}</Text>
    </GlassCard>)}</>;
}

function Answer({turn}:{turn:Turn}) {
  return <View style={ui.group}>
    <Text style={ui.meta}>You · {stamp(turn.asked)}</Text>
    <Text style={ui.heading}>{turn.question}</Text>
    <Text style={ui.meta}>FINASTA · Local · {stamp(turn.answered)}</Text>
    {turn.message?<GlassCard><Text style={ui.meta}>{turn.message.startsWith('Saved ·')?'Completed':turn.message.startsWith('Save not confirmed')?'Check before retrying':turn.pending?'Review only':'Local response'}</Text><Text accessibilityLiveRegion="polite" style={ui.body}>{turn.message}</Text></GlassCard>:turn.response?<Cards items={turn.response}/>:<GlassCard>
      <Text style={ui.body}>I can only answer the supported summaries below. Choose a question or try “spending”. No action was taken.</Text>
    </GlassCard>}
  </View>;
}

// Keep keystrokes local. Only eligibility changes affect the review buttons.
type ComposerHandle={edit:(value:string)=>void; hasDraft:()=>boolean};
function Composer({ref,busy,missing,send,dirty,children}:{
  ref:React.Ref<ComposerHandle>;busy:boolean;missing?:string;send:(text:string)=>Promise<void>;
  dirty:(value:boolean)=>void;children:React.ReactNode;
}){
  const [draft,setDraft]=useState('');
  const current=useRef('');
  function edit(value:string){
    const changed=!!current.current.trim()!==!!value.trim();
    current.current=value;
    setDraft(value);
    if(changed)dirty(!!value.trim());
  }
  useImperativeHandle(ref,()=>({edit,hasDraft:()=>!!current.current.trim()}));
  return <>
        <GlassInput accessibilityLabel="Question or instruction" placeholder={missing?'Enter '+missing:'Ask or prepare an action'}
          maxLength={180} value={draft} editable={!busy} onChangeText={edit}
          autoComplete="off" spellCheck={false} autoCorrect={false} returnKeyType="send" onSubmitEditing={()=>void send(current.current)}/>
        <View style={ui.row}>
          <Action label="Send" disabled={busy||!draft.trim()} onPress={()=>void send(current.current)}/>
          {children}
        </View>
  </>;
}

export default function AssistantScreen(){
  const db=useSQLiteContext();
  const assistant=useMemo(()=>localAssistant(db),[db]);
  const router=useRouter();
  const engine=useMemo(()=>createSession(db),[db]);
  const [proposal,review]=useState<Proposal>();

  useEffect(()=>()=>engine.reset(),[engine]);
  function abandon(){engine.reset();review(undefined);}
  const [session,setSession]=useState(()=>empty());
  const [mode,setMode]=useState<ReturnType<typeof storageKind>|"open"|"error">(()=>{
    try{return storageKind(readHistory());}catch{return 'error' as const;}
  });
  const [password,setPassword]=useState('');
  const [repeat,setRepeat]=useState('');
  const [notice,notify]=useState('');
  const [saving,setSaving]=useState(false);
  const lock=useRef(false);
  const writing=useRef(false);
  const live=useRef(true);
  const vault=useRef<{password:string;value:string} | null>(null);
  const retain=mode==='open';
  const [executing,execute]=useState(false);
  useEffect(()=>{
    live.current=true;
    return ()=>{live.current=false;vault.current=null;};
  },[]);
  function clearFields(){setPassword('');setRepeat('');}
  function resetChat(state=empty()){
    abandon();setSession(state);edit('');expand(false);askDelete(false);clearFields();
  }
  function erase(){
    if(writing.current)return;
    vault.current=null;
    resetChat();
    try{
      eraseHistory({readHistory,storeHistory});
      setMode('off');notify('');
    }catch{
      setMode('error');
      notify('History off. Could not erase saved copies. Retry in Chats.');
    }
  }
  async function openChats(){
    if(writing.current||lock.current)return;
    writing.current=true;setSaving(true);notify('');
    try{
      const previous=readHistory();
      if(storageKind(previous)!==mode)throw Error();
      const state=mode==='locked'?await unlockChats(previous!,password):
        mode==='legacy'?recover(previous!):empty();
      const value=mode==='locked'?previous!:await protectChats({readHistory,storeHistory},
        previous,state,password,repeat,getRandomBytesAsync,()=>live.current);
      if(!live.current||readHistory()!==value)throw Error();
      resetChat(state);vault.current={password,value};setMode('open');
    }catch{notify('Could not open chats. Check the password, saved file and storage. Session only.');}
    finally{clearFields();writing.current=false;setSaving(false);}
  }
  async function dispatch(event:Parameters<typeof update>[1]){
    if(writing.current||!live.current)return;
    const next=update(session,event);
    const key=vault.current;
    if(!key){setSession(next);return;}
    // Do not acknowledge deletion until the new encrypted snapshot is durable.
    if(event.type!=='delete')setSession(next);
    writing.current=true;setSaving(true);
    try{
      key.value=await protectChats({readHistory,storeHistory},key.value,next,key.password,key.password,
        getRandomBytesAsync,()=>live.current&&vault.current===key);
      if(event.type==='delete')setSession(next);
    }catch{
      vault.current=null;setMode('locked');
      notify('Chats could not be updated. Previous saved copies may remain. Reopen to check. History is off.');
    }finally{writing.current=false;setSaving(false);}
  }
  const composer=useRef<ComposerHandle>(null);
  const [dirty,setDirty]=useState(false);
  const edit=(text:string)=>composer.current?.edit(text);
  const [period,select]=useState<WindowName>('Month to date');
  const [processing,setBusy]=useState(true);
  const busy=processing||saving;
  const [failed,fail]=useState(false);
  const [confirm,askDelete]=useState(false);
  const [preview,setPreview]=useState<Insight[]>([]);
  const [manage,show]=useState(false);
  const [older,expand]=useState(false);
  const [help,showHelp]=useState(false);
  const scroll=useRef<React.ComponentRef<typeof ScrollView>>(null);
  const thread=session.threads.find(t=>t.id===session.current)!;
  const latest=thread.turns[0];

  useEffect(()=>{
    let active=true;
    lock.current=true;
    assistant.answer(questions.summary,period).then(items=>{
      if(active && items) setPreview(items);
    }).catch(()=>{if(active) fail(true);}).finally(()=>{
      if(active){lock.current=false;setBusy(false);}
    });
    return ()=>{active=false;};
  },[assistant,period]);

  async function send(text:string,expected?:string,label?:string){
    const question=text.trim();
    if(!question || writing.current || lock.current) return;
    lock.current=true;
    Keyboard.dismiss();
    const asked=Date.now();
    setBusy(true);
    fail(false);
    expand(false);
    clearFields();show(false);showHelp(false);
    askDelete(false);
    scroll.current?.scrollTo({y:0});
    try {
      execute(/^confirm\b/i.test(question));
      const reply=await engine.input({source:'text',text:question},period,expected);
      review(reply.proposal);
      await dispatch({type:'answer',turn:{pending:!!reply.proposal&&!reply.response,suggestions:reply.suggestions,question:label??question,asked,message:reply.message,response:reply.response??null,answered:Date.now()}});
      if(reply.reference){
        setPreview([]);
        try{setPreview(await assistant.answer(questions.summary,period)??[]);}catch{fail(true);}
      }
      edit('');
    } catch { fail(true); edit(question); }
    finally { execute(false);lock.current=false; setBusy(false); }
  }

  return <GlassScreen cacheGlass>
    <ScrollView {...pageScrollProps} removeClippedSubviews={Platform.OS === 'android'} ref={scroll} contentContainerStyle={ui.page} keyboardShouldPersistTaps="handled">
      <PageHeader leading={<Text accessibilityRole="header" style={ui.title}>FINASTA AI</Text>}>
        <GlassChoice label="‹ Back" selected={false} onPress={()=>router.canGoBack()?router.back():router.replace('/')}/>
      </PageHeader>
      <FinancialSummaryCard>
        <Text style={ui.heading}>Ask or record</Text>
        <Text style={ui.meta}>Offline · Review before saving{!cloud.available?' · Cloud chat not connected':''}</Text>
        <Text style={ui.body}>INR only. Report dates filter history, not new postings.</Text>
        <View style={ui.row}>{windows.map(w=><GlassChoice key={w} disabled={busy||!!proposal}
          selected={period===w} label={w} onPress={()=>{
            if(w!==period){abandon();setBusy(true);fail(false);setPreview([]);select(w);}
          }}/>)}</View>
        <Composer ref={composer} busy={busy} missing={proposal?.missing} send={send} dirty={setDirty}>
          <Action light label="Examples" disabled={busy} onPress={()=>showHelp(!help)}/>
          <Action light label="Chats" disabled={busy||!!proposal} onPress={()=>{clearFields();show(!manage);askDelete(false);}}/>
        </Composer>
      </FinancialSummaryCard>
      {help && <GlassCard>
        <Text style={ui.heading}>Things to try</Text>
        <Text style={ui.body}>{['Fuel cost me 300','How much did I spend on food this month?','What about last month?','Show me the transactions','Show my last five transactions','Add 1500 salary received','Change yesterday’s fuel expense to 350',
          'Transfer 500 from Bank to Cash','Set my food budget to 4000','Create a savings goal of 25000','Add 500 to emergency savings',
          'I paid 4356 for my bike EMI','I borrowed 2000 from Joshua','Sarath returned 255','I paid 1000 towards my credit card'].join('\n')}</Text>
        <Text style={ui.meta}>Use your own names. New postings default to today. Review every detail. Recording a payment here never sends money.</Text>
      </GlassCard>}
      {manage && <GlassCard>
        <Text style={ui.heading}>Local chats</Text>
        <Text style={ui.meta}>Five chats · ten exchanges each. Saving is optional and password protected. Opening saved chats replaces temporary chats. Forgetting the password means you can only erase saved chats. Restoring a backup erases saved chats.</Text>
        {mode==='legacy'&&<Text style={ui.body}>Older chats are unencrypted. Protect them with a new password or erase them.</Text>}
        {mode==='error'&&<Text style={ui.error}>Unreadable chat storage. Saved data has not been opened.</Text>}
        {!retain && mode!=='error' && <>
          <GlassInput secureTextEntry autoComplete="off" autoCorrect={false} maxLength={256} editable={!busy}
            accessibilityLabel="Chat password" placeholder="Chat password (12–256 characters)" value={password} onChangeText={setPassword}/>
          {mode!=='locked'&&<GlassInput secureTextEntry autoComplete="off" autoCorrect={false} maxLength={256} editable={!busy}
            accessibilityLabel="Repeat chat password" placeholder="Repeat password" value={repeat} onChangeText={setRepeat}/>}
          <Action light disabled={busy||!password||(mode!=='locked'&&(password!==repeat||Array.from(password).length<12))}
            label={mode==='locked'?'Unlock saved chats':mode==='legacy'?'Encrypt older chats':'Keep encrypted history'} onPress={()=>void openChats()}/>
        </>}
        {mode!=='off'&&<Action light disabled={busy} label="Turn off and erase history" onPress={erase}/>}
        {session.threads.map(t=><GlassChoice key={t.id} disabled={busy} selected={session.current===t.id}
          label={'Chat '+t.id+' · '+(t.turns[0]?.question.slice(0,26)??'Empty')}
          onPress={()=>{clearFields();abandon();dispatch({type:'select',id:t.id});show(false);edit('');expand(false);}}/>)}
        <View style={ui.row}>
          <Action label="New chat" disabled={busy||session.threads.length>=5}
            onPress={()=>{clearFields();abandon();dispatch({type:'new'});show(false);edit('');expand(false);}}/>
          <Action light destructive disabled={busy} label={confirm?'Confirm deletion':'Delete chat'} onPress={()=>{
            if(!confirm) return askDelete(true);
            clearFields();abandon();dispatch({type:'delete'});askDelete(false);edit('');expand(false);
          }}/>
        </View>
      </GlassCard>}
      {!!notice&&<Text accessibilityRole="alert" style={ui.error}>{notice}</Text>}
      {!manage&&!retain&&mode!=='off'&&<Text style={ui.meta}>Saved chats unavailable until opened in Chats. Temporary session.</Text>}
      {busy&&<Text accessibilityLiveRegion="polite" style={ui.meta}>{saving?'Protecting chats…':executing?'Checking confirmation and saving…':'Checking local records…'}</Text>}
      {busy && <ActivityIndicator accessibilityLabel="Processing locally" color={palette.text}/>}
      {failed && <Text accessibilityRole="alert" style={ui.error}>Couldn’t verify local data. Try asking again.</Text>}
      {latest && <Answer turn={latest}/>}
      {proposal && <GlassCard>
        <Text style={ui.heading}>{proposal.title} · Not saved</Text>
        <Text style={ui.meta}>Expires five minutes after starting. Cancel to change chats.</Text>
        {proposal.lines.map((line,i)=><Text key={i} style={ui.body}>{line}</Text>)}
        {!!proposal.missing && <Text style={ui.name}>Choose or enter {proposal.missing}</Text>}
        {proposal.choices.map(c=><Action key={c.value} light label={c.label} disabled={busy}
          onPress={()=>void send(proposal.missing+': '+c.value,proposal.id,c.label)}/>)}
        {!!proposal.confirm && <Action label={proposal.confirm} destructive={proposal.level==='C'}
          disabled={busy||dirty} onPress={()=>{if(composer.current&&!composer.current.hasDraft())void send(proposal.confirm!,proposal.id);}}/>}
        <Action label="Cancel" light disabled={busy} onPress={()=>void send('Cancel',proposal.id)}/>
        <Text style={ui.meta}>Edit a field below or type “Make it 450”. Send changes before confirming.</Text>
        <View style={ui.row}>{proposal.editable.map(key=><GlassChoice key={key} label={key} selected={false}
          disabled={busy} onPress={()=>{edit(key+': ');scroll.current?.scrollTo({y:0});}}/>)}</View>
      </GlassCard>}
      {!latest&&!busy&&<Text style={ui.body}>Start with a question or prepare an expense. Nothing is posted until you confirm.</Text>}
      <Text style={ui.heading}>Suggested questions</Text>
      <View style={ui.row}>{[...(latest?.suggestions??[]),'Compare categories','Recurring expenses','Savings projections',...Object.values(questions)].filter((q,i,a)=>a.indexOf(q)===i).map(q=>
        <GlassChoice key={q} label={q} selected={false} disabled={busy} onPress={()=>void send(q)}/>)}</View>
      {(!latest||latest.message?.startsWith('Saved ·')) && !!preview.length && <><Text style={ui.heading}>Your overview</Text><Cards items={preview}/></>}
      {thread.turns.length>1 && <Action light label={older?'Hide earlier messages':'Earlier messages'} onPress={()=>expand(!older)}/>}
      {older && thread.turns.slice(1).map(t=><Answer key={t.asked} turn={t}/>)}
      <Text style={ui.meta}>Answers are snapshots. Ask again for updated figures. {retain?'History kept locally.':'History off.'} Unconfirmed drafts expire after five minutes or on exit.</Text>
    </ScrollView>
  </GlassScreen>;
}
