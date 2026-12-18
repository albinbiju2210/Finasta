import { useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { applyExcess, correctPayment, undoAllocation } from '../core/emi-corrections';
import { allocateLoanPayment } from '../core/loan-payment';
import type { Detail } from './commitment-model';
import { Action, money, ui } from './account-ui';
import { GlassInput } from './glass';
import { amountInput, parseAmount, validDay } from './transaction-model';

type Mode='Allocate excess'|'Correct payment'|'Reverse payment'|'Undo allocation';

export function EmiActions({data,p,saved}:{data:Detail;p:Detail['payments'][number];saved:(s:string)=>void}){
  const db=useSQLiteContext();
  const [mode,set]=useState<Mode>();
  const [amount,change]=useState('');
  const [day,date]=useState(p.paid_at.slice(0,10));
  const [reason,note]=useState('');
  const [error,warn]=useState('');
  const [busy,block]=useState(false);
  const lock=useRef(false);
  const [request,key]=useState('');
  const {item,next}=data;
  const loan=item.loan;
  const row=data.schedule.find(x=>x.installment===p.installment_number);
  if(!loan||data.conflict||!row)return null;
  const canApply=p.available>0&&item.active&&!!next;
  const modes:Mode[]=[];
  if(canApply)modes.push('Allocate excess');
  if(data.undo?.payment_id===p.id)modes.push('Undo allocation');
  if(p.id===data.correctable&&!p.allocated.length)modes.push('Correct payment','Reverse payment');
  if(!mode)return <>
    {p.available>0&&<Text style={ui.meta}>{canApply?'Keep excess unapplied or apply it to the next unpaid installment.':'No eligible installment. Excess remains unapplied.'}</Text>}
    <View style={ui.row}>{modes.map(m=><Action light key={m} label={m} onPress={()=>{
      set(m);warn('');change(amountInput(m==='Allocate excess'?Math.min(p.available,next!.remaining):p.amount_paise));
      key('allocation_'+Date.now()+'_'+Math.random());
    }}/>)}</View>
  </>;
  const allocate=mode==='Allocate excess',undo=mode==='Undo allocation',reverse=mode==='Reverse payment';
  const value=parseAmount(amount);
  const target=allocate?next!:row;
  const valid=undo||reverse||!!value&&(allocate?value<=Math.min(p.available,target.remaining):validDay(day));
  const split=value&&valid&&!undo&&!reverse?allocateLoanPayment({installment:target,paymentAmountPaise:value,
    alreadyPaidInterestPaise:target.interest-(allocate?0:p.interest_paid_paise),
    alreadyPaidPrincipalPaise:target.principal-(allocate?0:p.principal_paid_paise)}):null;
  const principal=loan.outstandingPrincipalPaise+(undo?data.undo!.principal_paid_paise:allocate?0:p.principal_paid_paise)-(split?.principalPaidPaise??0);
  async function save(){
    if(lock.current||!valid)return;
    lock.current=true;block(true);
    try{
      if(allocate)await applyExcess(db,p.id,target.installment,value!,p.available,request);
      else if(undo)await undoAllocation(db,item.id,data.undo!.id);
      else await correctPayment(db,p.id,reason,reverse?undefined:{amount:value!,day});
      set(undefined);saved('Schedule and balances updated.');
    }catch(e){warn(e instanceof Error&&!/sqlite|exception|constraint/i.test(e.message)?e.message:'Could not save. Reopen the loan to check.');}
    finally{lock.current=false;block(false);}
  }
  return <View style={ui.group}>
    <Text style={ui.heading}>{mode}</Text>
    {undo?<Text style={ui.body}>Return {money(data.undo!.amount_paise)} to unapplied funds. No cash movement.</Text>:<>
      <Text style={ui.meta}>Installment {target.installment} · Scheduled {money(target.emiPaise)}</Text>
      {!reverse&&<GlassInput accessibilityLabel="Amount in rupees" keyboardType="decimal-pad" value={amount} onChangeText={change}/>}
      {mode==='Correct payment'&&<GlassInput accessibilityLabel="Payment date" value={day} onChangeText={date}/>}
      {!allocate&&<GlassInput accessibilityLabel="Correction reason" placeholder="Reason (optional)" value={reason} onChangeText={note}/>}
      <Text style={ui.body}>{allocate?'No new debit. Interest first, then principal.':reverse?'Restore the full payment to its account and reopen the installment.':'Replace the original debit on the same account.'}</Text>
    </>}
    {!!split&&<Text style={ui.meta}>Interest {money(split.interestPaidPaise)} · Principal {money(split.principalPaidPaise)} · Unapplied {money(allocate?p.available-value!:split.unappliedPaise)}</Text>}
    <Text style={ui.name}>{valid?'Principal after · '+money(principal):'Check the amount and date.'}</Text>
    {!!error&&<Text accessibilityRole="alert" style={ui.error}>{error}</Text>}
    <Action label={'Confirm · '+mode} disabled={!valid||busy} onPress={save}/>
    <Action light label="Cancel" disabled={busy} onPress={()=>set(undefined)}/>
  </View>;
}
