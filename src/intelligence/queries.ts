import type { SQLiteDatabase as DB } from 'expo-sqlite';
import { listing } from './listing';
import { details } from '../components/commitment-model';
import { catalog } from '../components/budget-model';
import { listBudgetPeriods,getBudgetPeriodSummary } from '../core/budget-workflows';
import { getAccountTransfers } from '../core/account-transfers';
import { getAccountBalances } from '../core/account-balances';
import { readCard } from '../core/card-service';
import type { Period } from './period';
import { until } from './report-range';
import { rupees,same } from './operations';

export type ReadResult={message:string;record?:string};
export async function query(db:DB,question:string,day:string,range:Period):Promise<ReadResult|undefined>{
  const s=question.toLowerCase().replace(/[?.!]+$/,'');
  const budget=s.match(/^how much of (?:my )?(.+?) budget is left$/);
  if(budget){
    const lines:string[]=[];
    for(const b of (await catalog(db)).filter(b=>b.is_active)){
      const p=(await listBudgetPeriods(db,b.id)).find(p=>p.status==='active'&&p.period_start<=day&&p.period_end>=day);
      if(!p)continue;
      const summary=await getBudgetPeriodSummary(db,p.id);
      for(const a of summary?.allocations??[])if(same(a.name,budget[1]))
        lines.push(b.name+' · '+a.name+' · spent '+rupees(a.spentPaise)+' · remaining '+rupees(a.remainingPaise)+' through '+p.period_end);
    }
    return {message:lines.join('\n')||'No matching current allocation. Check Budgets.'};
  }
  if(!/^(show|find|list|search|what|how much)\b/.test(s))return;
  const lines:string[]=[];
  if(/transactions?|^find /.test(s))return listing(db,s,range);
  if(/transfers?/.test(s)){
    for(const r of await getAccountTransfers(db)){
      if(r.occurred_at<range.from||r.occurred_at>=until(range))continue;
      lines.push([r.occurred_at.slice(0,10),r.source_account_name+' → '+r.destination_account_name,rupees(r.amount_paise),r.status,r.id].join(' · '));
      if(lines.length===5)break;
    }
  }else if(/statements?/.test(s)){
    for(const card of (await getAccountBalances(db)).filter(a=>a.type==='credit')){
      const {book}=await readCard(db,card.id);
      for(const row of book.statements.slice(-5).reverse())lines.push([card.name,row.day,rupees(row.balance),row.due].join(' · '));
    }
  }else if(/excess|unapplied|emi allocation/.test(s)){
    for(const loan of await db.getAllAsync<{id:string;name:string}>("SELECT id,name FROM financial_commitments WHERE commitment_type='emi' ORDER BY name")){
      for(const p of (await details(db,loan.id)).payments.filter(p=>p.unapplied_paise>0))
        lines.push([loan.name,p.paid_at.slice(0,10),'Excess '+rupees(p.unapplied_paise),
          'Allocated '+rupees(p.manually_allocated_paise),'Available '+rupees(p.available)].join(' · '));
      if(lines.length>=5)break;
    }
  }else return;
  return {message:lines.length?'Up to five matches\n'+lines.slice(0,5).join('\n'):'No matching records.'};
}
