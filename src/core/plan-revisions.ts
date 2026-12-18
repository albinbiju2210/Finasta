import type { SQLiteDatabase as DB } from 'expo-sqlite';
import { transaction } from './database/ownership';
import { archivePlan, archived, updateIncomePlan, setIncomePlanActive, type IncomePlan, type IncomePlanInput } from './income-plans';
import { changes, currentValue, logChange, today } from './journal';

export type Command='Activate'|'Deactivate'|'Archive'|'Restore'|'Complete';
export function completed(plan:IncomePlan) {
  try{return JSON.parse(plan.configuration_json)?.completedOn;}catch{return undefined;}
}

// Every UI mutation takes a snapshot before changing the current terms.
// The first edit retains the previously displayed schedule through yesterday.
export function revisePlan(db:DB,plan:IncomePlan,command:Command|IncomePlanInput,day=today()){
  return transaction(db,async tx=>{
    const row=await tx.getFirstAsync<IncomePlan>('SELECT * FROM income_plans WHERE id=?',plan.id);
    if(!row||Object.keys(plan).some(k=>row[k as keyof IncomePlan]!==plan[k as keyof IncomePlan]))
      throw Error('Plan changed. Reopen it first.');
    const [latest]=await changes(tx,'terms',plan.id,1);
    if(latest&&JSON.parse(latest.new_values_json!).day>day)throw Error('Check the device date.');
    if(typeof command!=='string')await updateIncomePlan(tx,plan.id,command);
    else if(command==='Archive'||command==='Restore')await archivePlan(tx,plan,command==='Archive');
    else if(command==='Complete'){
      await tx.runAsync("UPDATE income_plans SET is_active=0,configuration_json=json_set(configuration_json,'$.completedOn',?),updated_at=CURRENT_TIMESTAMP WHERE id=?",day,plan.id);
    }else{
      await setIncomePlanActive(tx,plan.id,command==='Activate');
      if(command==='Activate')await tx.runAsync("UPDATE income_plans SET configuration_json=json_remove(configuration_json,'$.completedOn') WHERE id=?",plan.id);
    }
    await logChange(tx,'terms',row.id,plan,{day},typeof command==='string'?command:'Edited');
  });
}

export type PeriodPlan = IncomePlan & {effective?:string; through?:string};
export async function periods(db:DB,plans:IncomePlan[]){
  const revisions=await db.getAllAsync<{entity_id:string;old_values_json:string;new_values_json:string}>(
    "SELECT entity_id,old_values_json,new_values_json FROM change_logs WHERE entity_type='terms' ORDER BY rowid");
  const result:PeriodPlan[]=[];
  const since=new Map<string,string>();
  for(const r of revisions){
    const before:IncomePlan=JSON.parse(r.old_values_json);
    const date=JSON.parse(r.new_values_json).day;
    const effective=since.get(r.entity_id);
    const through=new Date(Date.parse(date)-86400000).toISOString().slice(0,10);
    if(before.is_active&&(!effective||through>=effective))result.push({...before,effective,through});
    since.set(r.entity_id,date);
  }
  for(const p of plans)if(p.is_active)result.push({...p,effective:since.get(p.id)});
  return result;
}

export type Receipt={id:string;amount_paise:number;description:string;day:string;account:string;plan:string|null;revision:string};
const eligible=`SELECT t.id,t.amount_paise,t.description,substr(t.occurred_at,1,10) day,a.name account,
  json_extract(${currentValue('receipt','t.id')},'$.plan') plan,
  (SELECT id FROM change_logs WHERE entity_type='entry' AND entity_id=t.id ORDER BY rowid DESC LIMIT 1) revision
  FROM transactions t JOIN accounts a ON a.id=t.account_id
  WHERE t.type='income' AND a.type!='credit'
  AND EXISTS(SELECT 1 FROM change_logs WHERE entity_type='entry' AND entity_id=t.id AND action='created')
  AND NOT EXISTS(SELECT 1 FROM personal_operations WHERE transaction_id=t.id)
  AND NOT EXISTS(SELECT 1 FROM commitment_payments WHERE transaction_id=t.id)`;

export async function receipts(db:DB,plan:string,from:string,to:string){
  const rows=await db.getAllAsync<Receipt>(`SELECT * FROM (${eligible})
    WHERE day BETWEEN ? AND ? AND (plan IS NULL OR plan=?) ORDER BY day DESC,id`,from,to,plan);
  const total=rows.reduce((sum,r)=>sum+(r.plan?r.amount_paise:0),0);
  if(!Number.isSafeInteger(total))throw Error('Receipt total too large.');
  return {rows,total};
}

export function linkReceipt(db:DB,plan:string,receipt:Receipt,unlink=false){
  return transaction(db,async tx=>{
    const source=await tx.getFirstAsync<Receipt>(eligible+' AND t.id=?',receipt.id);
    const target=await tx.getFirstAsync<IncomePlan>('SELECT * FROM income_plans WHERE id=?',plan);
    if(!source||!target||source.revision!==receipt.revision||source.plan!==(unlink?plan:null)||
      (!unlink&&(archived(target)||source.day<target.start_date)))
      throw Error('Receipt changed, already linked or outside this plan. Refresh first.');
    const value={plan,amount:source.amount_paise,day:source.day};
    await logChange(tx,'receipt',source.id,unlink?value:null,unlink?null:value);
  });
}
