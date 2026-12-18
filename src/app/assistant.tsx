import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Action, money, ui } from '@/components/account-ui';
import { FinancialSummaryCard, GlassCard, GlassChoice, GlassInput, GlassScreen } from '@/components/glass';
import { PageHeader, pageScrollProps } from '@/components/page-header';
import { palette } from '@/constants/theme';
import { cloud, localAssistant, type WindowName } from '@/intelligence/assistant';
import { questions } from '@/intelligence/context';
import { empty, update, type Turn } from '@/intelligence/conversation';
import type { Insight } from '@/intelligence/insights';
import { windows } from '@/intelligence/period';

const sources = {flow:'Analytics',accounts:'Accounts',personal:'Debts & Receivables',
  loans:'Loans',savings:'Savings',upcoming:'Commitments',budgets:'Budgets'};
const stamp = (time:number) => new Date(time).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'});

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
    {turn.response?<Cards items={turn.response}/>:<GlassCard>
      <Text style={ui.body}>I can only answer the supported summaries below. Choose a question or try “spending”. I can’t change records.</Text>
    </GlassCard>}
  </View>;
}

export default function AssistantScreen(){
  const db=useSQLiteContext();
  const assistant=useMemo(()=>localAssistant(db),[db]);
  const router=useRouter();
  const [session,dispatch]=useReducer(update,empty());
  const [draft,edit]=useState('');
  const [period,select]=useState<WindowName>('Month to date');
  const [busy,setBusy]=useState(true);
  const [failed,fail]=useState(false);
  const [confirm,askDelete]=useState(false);
  const [preview,setPreview]=useState<Insight[]>([]);
  const [manage,show]=useState(false);
  const [older,expand]=useState(false);
  const scroll=useRef<React.ComponentRef<typeof ScrollView>>(null);
  const lock=useRef(false);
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

  async function send(text:string){
    const question=text.trim();
    if(!question || lock.current) return;
    lock.current=true;
    Keyboard.dismiss();
    const asked=Date.now();
    setBusy(true);
    fail(false);
    expand(false);
    show(false);
    askDelete(false);
    scroll.current?.scrollTo({y:0});
    try {
      const response=await assistant.answer(question,period);
      dispatch({type:'answer',turn:{question,asked,response,answered:Date.now()}});
      edit('');
    } catch { fail(true); edit(question); }
    finally { lock.current=false; setBusy(false); }
  }

  return <GlassScreen>
    <ScrollView {...pageScrollProps} ref={scroll} contentContainerStyle={ui.page} keyboardShouldPersistTaps="handled">
      <PageHeader leading={<Text accessibilityRole="header" style={ui.title}>FINASTA AI</Text>}>
        <GlassChoice label="‹ Back" selected={false} onPress={()=>router.canGoBack()?router.back():router.replace('/')}/>
      </PageHeader>
      <FinancialSummaryCard>
        <Text style={ui.heading}>Ask about your money</Text>
        <Text style={ui.meta}>Local summaries · Read only{!cloud.available?' · Cloud chat not connected':''}</Text>
        <Text style={ui.body}>Choose a period for income and spending. Balances and obligations are current. Ask again after changing dates.</Text>
        <View style={ui.row}>{windows.map(w=><GlassChoice key={w} disabled={busy}
          selected={period===w} label={w} onPress={()=>{
            if(w!==period){setBusy(true);fail(false);setPreview([]);select(w);}
          }}/>)}</View>
        <GlassInput accessibilityLabel="Financial question" placeholder="Try “How much did I spend?”"
          maxLength={180} value={draft} editable={!busy} onChangeText={edit}
          autoCorrect={false} returnKeyType="send" onSubmitEditing={()=>void send(draft)}/>
        <View style={ui.row}>
          <Action label="Ask" disabled={busy||!draft.trim()} onPress={()=>void send(draft)}/>
          <Action light label="Chats" disabled={busy} onPress={()=>{show(!manage);askDelete(false);}}/>
        </View>
      </FinancialSummaryCard>
      {manage && <GlassCard>
        <Text style={ui.heading}>Session chats</Text>
        <Text style={ui.meta}>Up to five chats, ten exchanges each. Leaving this screen clears them.</Text>
        {session.threads.map(t=><GlassChoice key={t.id} selected={session.current===t.id}
          label={'Chat '+t.id+' · '+(t.turns[0]?.question.slice(0,26)??'Empty')}
          onPress={()=>{dispatch({type:'select',id:t.id});show(false);edit('');expand(false);}}/>)}
        <View style={ui.row}>
          <Action label="New chat" disabled={session.threads.length>=5}
            onPress={()=>{dispatch({type:'new'});show(false);edit('');expand(false);}}/>
          <Action light destructive label={confirm?'Confirm deletion':'Delete chat'} onPress={()=>{
            if(!confirm) return askDelete(true);
            dispatch({type:'delete'});askDelete(false);edit('');expand(false);
          }}/>
        </View>
      </GlassCard>}
      {busy && <ActivityIndicator accessibilityLabel="Reading local summaries" color={palette.text}/>}
      {failed && <Text accessibilityRole="alert" style={ui.error}>Couldn’t verify local data. Try asking again.</Text>}
      {latest && <Answer turn={latest}/>}
      <Text style={ui.heading}>Suggested questions</Text>
      <View style={ui.row}>{Object.values(questions).map(q=>
        <GlassChoice key={q} label={q} selected={false} disabled={busy} onPress={()=>void send(q)}/>)}</View>
      {!latest && !!preview.length && <><Text style={ui.heading}>Your overview</Text><Cards items={preview}/></>}
      {thread.turns.length>1 && <Action light label={older?'Hide earlier messages':'Earlier messages'} onPress={()=>expand(!older)}/>}
      {older && thread.turns.slice(1).map(t=><Answer key={t.asked} turn={t}/>)}
      <Text style={ui.meta}>Answers are snapshots. Ask again for updated figures. Chats are cleared when you leave.</Text>
    </ScrollView>
  </GlassScreen>;
}
