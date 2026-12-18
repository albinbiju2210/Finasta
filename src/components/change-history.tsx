import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { changes, type Change } from '../core/journal';
import { Action, money, ui } from './account-ui';

function describe(value:string|null){
  if(!value)return '';
  try {
    const row=JSON.parse(value);
    return [row.description,row.type,row.category,row.account,money(row.amount_paise),
      row.occurred_at?.slice(0,10),row.payment_method,row.notes].filter(Boolean).join(' · ');
  } catch {return 'Record unavailable';}
}

export function ChangeHistory({entry,kind='entry',revision}:{entry?:string;kind?:string;revision?:object}){
  const db=useSQLiteContext();
  const [rows,set]=useState<Change[]>([]);
  const [failed,fail]=useState(false);
  const [limit,more]=useState(8);
  useEffect(()=>{
    let active=true;
    changes(db,kind,entry,limit+1).then(items=>{if(active){fail(false);set(items);}}).catch(()=>{if(active)fail(true);});
    return ()=>{active=false;};
  },[db,kind,entry,limit,revision]);
  return <>
    {failed?<Text style={ui.error}>Could not read changes.</Text>:!rows.length?<Text style={ui.meta}>No recorded changes yet.</Text>:null}
    {rows.slice(0,limit).map(r=><View key={r.id} style={ui.group}>
      <Text style={ui.name}>{r.action==='deleted'?'Reversed':r.action==='created'?'Recorded':'Corrected'} · {r.changed_at} UTC</Text>
      {!!r.old_values_json&&<Text style={ui.meta}>Before · {describe(r.old_values_json)}</Text>}
      {!!r.new_values_json&&<Text style={ui.body}>{describe(r.new_values_json)}</Text>}
      {!!r.change_reason&&<Text style={ui.meta}>{r.change_reason}</Text>}
    </View>)}
    {rows.length>limit&&<Action light label="Older changes" onPress={()=>more(limit+8)}/>}
  </>;
}
