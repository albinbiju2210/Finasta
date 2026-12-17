import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { readCard, type CardInput } from '../core/card-service';
import type { Event } from '../core/database/cards';
import { parseRupeesToPaise } from '../core/money';
import { todayLocal } from '../core/personal';
import { GlassCard, GlassInput, GlassChoice } from './glass';
import { Action, money, ui, useAccountRead } from './account-ui';
import { useSubmission } from './submission';

export function CardPanel({card,archived,onChange}:{card:string;archived:boolean;onChange:()=>void}) {
  const db=useSQLiteContext();
  const {data,refresh,failed}=useAccountRead(useCallback(()=>readCard(db,card),[db,card]));
  const [mode,setMode]=useState<CardInput['action']>();
  const [day,setDay]=useState(todayLocal);
  const [extra,setExtra]=useState('');
  const [amount,setAmount]=useState('');
  const [source,setSource]=useState('');
  const [target,setTarget]=useState<Event>();
  const [error,setError]=useState('');
  const submission=useSubmission('card',()=>{refresh();onChange();setMode(undefined);},undefined,card);
  if(failed) return <Action light label="Retry card history" onPress={refresh}/>;
  if(!data) return <Text style={ui.body}>Loading card…</Text>;
  const {book,funding}=data;
  function start(kind:CardInput['action'],original?:Event) {
    setMode(kind); setTarget(original); setAmount(''); setExtra(''); setError(''); setSource(''); setDay(todayLocal());
  }
  const labels={opening:'Confirm opening',payment:'Pay card',statement:'Add statement',refund:'Refund',reverse:'Reverse'};
  function save() {
    if(!mode) return;
    const paise=mode==='statement'?0:mode==='reverse'?target?.amount:parseRupeesToPaise(amount);
    const ceiling=mode==='opening'&&extra.trim()?parseRupeesToPaise(extra):undefined;
    if(paise==null||ceiling===null) return setError('Enter valid rupees with up to two decimal places.');
    if(mode==='payment'&&!source) return setError('Choose the paying account.');
    setError('');
    const input:CardInput={card,action:mode,amountPaise:paise,occurredAt:day.trim(),ceiling,
      description:labels[mode]+(target?' · '+target.description:''),
      funding:source||undefined,original:target?.id,due:mode==='statement'&&extra.trim()?extra.trim():undefined};
    void submission.submit({kind:'card',input});
  }
  const active=!archived&&!submission.review;
  return <GlassCard style={{gap:12}}>
    <Text style={ui.heading}>Card activity</Text>
    <Text style={ui.body}>Add purchases in Activity. Card payments reduce cash and liability without adding spending. Refunds adjust spending on the refund date.</Text>
    {book.anchor && <Text style={ui.body}>Opening · {book.anchor.day} · {money(book.anchor.amount)}</Text>}
    {book.available!==null && <Text style={ui.body}>Unused limit · {money(book.available)}</Text>}
    {submission.review}
    {!!submission.error && <Text accessibilityRole="alert" style={ui.error}>{submission.error}</Text>}
    {active && !mode && <View style={ui.row}>
      {!book.anchor && <Action label="Confirm opening" onPress={()=>start('opening')}/>}
      {book.balance!==null && book.balance>0 && <Action label="Pay card" onPress={()=>start('payment')}/>}
      <Action light label="Add statement" onPress={()=>start('statement')}/>
    </View>}
    {active && mode && <>
      <Text style={ui.name}>{labels[mode]} {target?.description}</Text>
      {mode==='opening' && <Text style={ui.body}>Enter verified debt at the start of the date, including older history. Include all legacy activity in the opening. New ledger entries from this date count separately. This opening is permanent. Leave it unknown if unsure.</Text>}
      {mode==='payment' && funding.map(a=><GlassChoice key={a.id} label={a.name} selected={a.id===source} onPress={()=>setSource(a.id)}/>)}
      {mode==='payment' && !funding.length && <Text style={ui.body}>Add a cash, bank or wallet account first.</Text>}
      {mode==='reverse' && <Text style={ui.body}>Post the opposite of {money(target?.amount??null)}. The original stays visible. Enter any replacement separately.</Text>}
      {mode!=='statement' && mode!=='reverse' && <GlassInput accessibilityLabel="Card amount" placeholder="Amount (₹)" keyboardType="decimal-pad" value={amount} onChangeText={setAmount}/>}
      <Text style={ui.meta}>{mode==='statement'?'Statement closing date':'Posting date'} · YYYY-MM-DD</Text>
      <GlassInput accessibilityLabel="Card date" value={day} onChangeText={setDay}/>
      {mode==='opening' && <GlassInput accessibilityLabel="Credit limit" placeholder="Optional credit limit (₹)" keyboardType="decimal-pad" value={extra} onChangeText={setExtra}/>}
      {mode==='statement' && <GlassInput accessibilityLabel="Due date" placeholder="Optional due date YYYY-MM-DD" value={extra} onChangeText={setExtra}/>}
      {!!error && <Text style={ui.error}>{error}</Text>}
      <Action disabled={submission.busy} label={'Save · '+labels[mode]} onPress={save}/>
      <Action disabled={submission.busy} light label="Cancel" onPress={()=>setMode(undefined)}/>
    </>}
    {book.statements.slice().reverse().map(s=><View key={s.day}>
      <Text style={ui.name}>Closing {s.day} · {s.balance!==null&&s.balance<0?'Credit ':''}{money(s.balance===null?null:Math.abs(s.balance))}</Text>
      <Text style={ui.meta}>{s.due?'Due '+s.due:'Due date unknown'}{s.start?' · Change since '+s.start+' '+money(s.movement):''}</Text>
    </View>)}
    {book.rows.slice().reverse().filter(e=>e.kind!=='opening'&&e.kind!=='statement').map(e=><View key={e.id} style={{gap:6}}>
      <Text style={ui.name}>{e.description} · {money(e.amount)}</Text>
      <Text style={ui.meta}>{e.day} · {e.kind}{e.cash_name?' · '+e.cash_name:''}{book.voided.has(e.id)?' · reversed':''}</Text>
      {active && !mode && !e.linked && e.kind!=='reverse' && !book.voided.has(e.id) && <View style={ui.row}>
        {e.kind==='purchase' && (book.refunded.get(e.id)??0)<e.amount && <Action light label="Refund" onPress={()=>start('refund',e)}/>}
        {!book.refunded.get(e.id) && <Action light label="Reverse" onPress={()=>start('reverse',e)}/>}
      </View>}
    </View>)}
  </GlassCard>;
}
