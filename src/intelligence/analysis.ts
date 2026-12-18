import type { SQLiteDatabase as DB } from 'expo-sqlite';
import { EXPENSE_AMOUNT_SQL, financeGroups } from '../core/financial-analytics';
import { signedTotal } from '../core/report-source';
import { savingsHighlights } from '../core/savings-goals';
import { windowFor,shift,type Period } from './period';
import { rupees,same } from './operations';
import { relativeDates } from './language';

export type Topic={category:string;range:Period;id:string};
export type Detail={message:string;topic?:Topic;record?:string;suggestions?:string[]};
const days=(a:string,b:string)=>1+(Date.parse(b)-Date.parse(a))/86400000;
export function pace(amount:number,elapsed:number,duration:number){
  if(![amount,elapsed,duration].every(Number.isSafeInteger)||amount<0||elapsed<=0||duration<elapsed)return null;
  const result=Number(BigInt(amount)*BigInt(duration)/BigInt(elapsed));
  return Number.isSafeInteger(result)?result:null;
}
export function rangeFor(input:string,day:string){
  const s=relativeDates(input,day);
  if(s==='today'||s==='yesterday'||/^\d{4}-\d\d-\d\d$/.test(s)){
    const date=s==='today'?day:s==='yesterday'?shift(day,-1):s;
    if(date>day||!Number.isFinite(Date.parse(date))||shift(date,0)!==date)return;
    return {from:date,to:date};
  }
  if(['last month','this month','last 30 days'].includes(s))
    return windowFor(day,s==='last month'?'Last month':s==='this month'?'Month to date':'Last 30 days');
}
const span=(p:Period)=>p.from+' – '+p.to;
const suggestions=['What about last month?','Show me the transactions','Compare categories'];
export async function analysis(db:DB,text:string,day:string,topic?:Topic):Promise<Detail|undefined>{
  const s=text.toLowerCase().replace(/[?.!]+$/,'');
  const current=windowFor(day,'Month to date'),last=windowFor(day,'Last month');
  const match=s.match(/^how much (?:did i spend|have i spent) on (.+?)(?: (this month|last month|last 30 days|today|yesterday|last \w+))?$/);
  const follow=s.match(/^(?:what about|how about|and) (.+)$/);
  const drill=/^(?:show|list)(?: me)? (?:the|those|these|its) transactions$/.test(s);
  if(match||((follow||drill)&&topic)){
    const range=match?rangeFor(match[2]||'this month',day):follow?rangeFor(follow[1],day):topic?.range;
    if(!range)return {message:'Which period? Try last month or yesterday.'};
    const list=await db.getAllAsync<{id:string;name:string}>("SELECT id,name FROM categories WHERE type='expense'");
    const rows=list.filter(c=>match?same(c.name,match[1]):c.id===topic?.id&&same(c.name,topic.category));
    if(rows.length!==1)return {message:'Which expense category? Use its exact name from Activity.'};
    const {name:category,id}=rows[0];
    const base={topic:{category,id,range},suggestions};
    const header='Analytics · '+category+' · '+span(range);
    if(!drill){
      const groups=await financeGroups(db,range.from,range.to,false);
      const total=groups.filter(g=>g.kind==='expense'&&g.category===id).reduce((n,g)=>signedTotal(n,g.amount),0);
      return {...base,message:header+'\nReported spending '+rupees(total)};
    }
    const entries=await db.getAllAsync<{id:string;day:string;label:string;amount:number}>(
      `SELECT t.id,substr(t.occurred_at,1,10) day,coalesce(x.description,e.description,'Adjustment') label,
      ${EXPENSE_AMOUNT_SQL} amount FROM card_report_entries t LEFT JOIN transactions x ON x.id=t.id
      LEFT JOIN card_events e ON 'card:'||e.id=t.id
      WHERE t.type='expense' AND t.category_id=? AND substr(t.occurred_at,1,10) BETWEEN ? AND ?
      AND (${EXPENSE_AMOUNT_SQL})<>0 ORDER BY t.occurred_at DESC,t.id LIMIT 6`,id,range.from,range.to);
    return {...base,record:entries.length===1?entries[0].id:undefined,message:header+'\n'+
      (entries.length?'Latest five · reported amounts\n'+entries.slice(0,5).map(e=>e.day+' · '+e.label+' · '+rupees(signedTotal(0,e.amount))+' · '+e.id).join('\n'):'No matching records.')};
  }
  if(/^(compare categories|compare months|spending trends?|month over month|compare .+ (?:and|vs) .+)$/.test(s)){
    const pair=s.match(/^compare (.+) (?:and|vs) (.+)$/);
    const groups=await financeGroups(db,last.from,day,false);
    const totals=new Map<string|null,{name:string;before:number;now:number}>();
    let before=0,now=0;
    for(const g of groups.filter(g=>g.kind==='expense')){
      const item=totals.get(g.category)??{name:g.name??'Uncategorized',before:0,now:0};
      if(g.bucket===day.slice(0,7)){item.now=signedTotal(item.now,g.amount);now=signedTotal(now,g.amount);}
      else{item.before=signedTotal(item.before,g.amount);before=signedTotal(before,g.amount);}
      totals.set(g.category,item);
    }
    const rows=[...totals.values()].filter(r=>!pair||same(r.name,pair[1])||same(r.name,pair[2]));
    if(pair&&[pair[1],pair[2]].some(name=>rows.filter(r=>same(name,r.name)).length!==1))return {message:'Choose two recorded categories by exact name.'};
    return {message:'Analytics · '+span(last)+' → '+span(current)+' (partial month)\nAll spending '+rupees(before)+' → '+rupees(now)+'\n'+
      (rows.sort((a,b)=>b.now-a.now).slice(0,5).map(r=>r.name+' · '+rupees(r.before)+' → '+rupees(r.now)).join('\n')||'No reported spending.')};
  }
  if(/^(?:show )?(?:my )?recurring expenses?$/.test(s)){
    const from=windowFor(last.from,'Last month').from;
    const rows=await db.getAllAsync<{label:string;amount:number;n:number}>(
      `SELECT trim(x.description) label,t.amount_paise amount,count(*) n FROM card_report_entries t JOIN transactions x ON x.id=t.id
       WHERE t.type='expense' AND t.amount_paise>0 AND trim(x.description)<>'' AND substr(t.occurred_at,1,10) BETWEEN ? AND ?
       AND NOT EXISTS(SELECT 1 FROM commitment_payments p WHERE p.transaction_id=t.id)
       AND NOT EXISTS(SELECT 1 FROM card_events c WHERE c.purchase=t.id)
       GROUP BY trim(x.description),t.amount_paise,t.account_id,t.category_id HAVING count(distinct substr(t.occurred_at,1,7))=3
       ORDER BY n DESC,label LIMIT 5`,from,day);
    return {message:'Activity · '+from+' – '+day+'\nPossible repeats across three months · ordinary non-card entries only\n'+
      (rows.map(r=>r.label+' · '+r.n+' × '+rupees(signedTotal(0,r.amount))).join('\n')||'No matches.')};
  }
  if(/^(?:show )?savings projections?$/.test(s)){
    const goals=await savingsHighlights(db);
    const lines=[];
    for(const g of goals){
      const row=await db.getFirstAsync<{n:number;adjusted:number}>(`SELECT sum(amount_paise) n,
        EXISTS(SELECT 1 FROM change_logs WHERE entity_type='saving' AND entity_id=?) adjusted
        FROM savings_contributions WHERE goal_id=? AND substr(contributed_at,1,10) BETWEEN ? AND ?`,g.id,g.id,last.from,last.to);
      const monthly=row?.adjusted?null:row?.n??null;
      lines.push(g.name+' · saved '+rupees(g.savedPaise)+' of '+rupees(g.targetPaise)+
        (monthly&&monthly>0?' · if '+rupees(monthly)+' repeats once, estimated '+rupees(signedTotal(g.savedPaise,monthly)):' · no reliable unadjusted pace'));
    }
    return {message:'Savings · as of '+day+' · based on '+span(last)+'\n'+(lines.join('\n')||'No active or paused goals.')};
  }
}
export { days };
