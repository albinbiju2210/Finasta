import { days,pace } from './analysis';
import type { Context } from './context';
import { isValidDateOnly } from '../core/emi-dates';
import type { Period } from './period';
import type { Tool } from './registry';

type Values = Record<string,number|null>;
export type Insight = {
  source:Tool; title:string; description:string; period:Period; values:Values;
  priority:'normal'|'attention';
};

export function validate(items:Insight[]) {
  if (!Array.isArray(items) || !items.length || items.length>16) throw Error('Invalid response');
  for(const item of items) {
    if(!item || !item.period || ![item.period.from,item.period.to].every(s=>typeof s==='string' && isValidDateOnly(s)) ||
      item.period.from>item.period.to || !item.values || Object.getPrototypeOf(item.values)!==Object.prototype ||
      !Object.keys(item.values).every(k=>k.trim() && k.length<=40) ||
      !['flow','budgets','accounts','loans','savings','personal','upcoming'].includes(item.source) ||
      !['normal','attention'].includes(item.priority) ||
      ![item.title,item.description].every(t=>typeof t==='string' && t.trim() && t.length<=300) ||
      !Object.values(item.values).every(v=>v===null || Number.isSafeInteger(v)))
      throw Error('Invalid insight');
  }
  return items;
}

export function insights(data:Context) {
  const items:Insight[]=[];
  const {day,flow,prior,budgets,accounts,loans,upcoming,savings,personal}=data;
  const now={from:day,to:day};
  function add(source:Tool,title:string,description:string,values:Values,period=now,alert=false){
    items.push({source,title,description,period,values,priority:alert?'attention':'normal'});
  }
  if(flow) {
    if(!flow.recorded) add('flow','No reportable activity','No income or spending entries in this range.',{},flow.period);
    else {
      add('flow',flow.net<0?'Expenses exceed income':flow.net>0?'Income exceeds expenses':'Income matches expenses',
        'Reported cash flow excludes transfers and identified principal. Older unclassified entries remain as recorded.',
        {Income:flow.income,Expenses:flow.expenses,Net:flow.net},flow.period,flow.net<0);
      if(prior?.recorded && prior.expenses>0 && flow.expenses>0) {
        // Compare integer amounts without multiplication overflow.
        const unusual=flow.expenses-prior.expenses >= Math.ceil(prior.expenses/4);
        add('flow',unusual?'Spending rose by at least 25%':'Spending comparison',
          'Compared with the preceding equal number of days, '+prior.period.from+' to '+prior.period.to+'.',
          {'This period':flow.expenses,Previous:prior.expenses},flow.period,unusual);
      } else if(data.intent==='spending')
        add('flow','No spending comparison','Both periods need positive recorded spending.',{},flow.period);
      if(data.intent==='spending') for(const row of flow.categories)
        add('flow',row.name,'Net category spending · up to five largest categories',{Expenses:row.amount},flow.period);
    }
  }
  if(budgets) {
    if(!budgets.length && data.intent==='budgets') add('budgets','No active budgets','No current limits to check.',{});
    for(const {name,summary:s} of budgets) {
      if(!s) { add('budgets',name,'Current period unavailable. Open Budgets to check the period.',{}); continue; }
      const near=s.limit>0 && s.remaining<=Math.floor(s.limit/5);
      const status=s.remaining<0?'Over budget':near?'At least 80% used':'Current budget';
      const estimate=pace(s.spent,days(s.period.from,day),days(s.period.from,s.period.to));
      const values:Values={Limit:s.limit,Spent:s.spent,Remaining:s.remaining};
      if(estimate!==null)values['Estimated period spend']=estimate;
      add('budgets',name,status+' · includes rollover. Through '+day+'. Estimate assumes unchanged daily pace. Up to five budgets.',
        values,s.period,near || s.remaining<0);
    }
  }
  if(upcoming) {
    const period={from:day,to:upcoming.through};
    if(!upcoming.items.length && data.intent==='upcoming')
      add('upcoming','No upcoming dates','No active commitments with a next due date in this range.',{},period);
    for(const row of upcoming.items)
      add('upcoming',row.name,(row.type==='emi'?'EMI':'Commitment')+' due '+row.due+
        ' · next five dates. Scheduled amount may differ from the unpaid amount.',{Scheduled:row.scheduled},period);
  }
  if(accounts) {
    const cards=data.intent==='cards';
    if(!cards) add('accounts','Available balance','Cash, bank and wallet accounts, including archived balances.',
      {Available:accounts.available});
    const rows=accounts.accounts.filter(a=>(a.type==='credit')===cards);
    if(!rows.length && cards) add('accounts','No credit cards','No card accounts recorded.',{});
    for(const a of rows.slice(0,10)) add('accounts',a.name,
      (a.archived?'Archived · ':'')+a.type+' · showing up to ten accounts',
      cards?{Outstanding:a.amount}:{Balance:a.amount});
  }
  if(loans) add('loans','Loan summary','Current outstanding principal and lifetime EMI interest paid. Incomplete principal stays unknown.',
    {Principal:loans.outstandingPrincipalPaise,'Interest paid':loans.interestPaidPaise});
  if(savings) {
    if(!savings.length) add('savings','No current goals','No active or paused goals to show.',{});
    for(const g of savings) add('savings',g.name,'Tracking only · up to five active or paused goals.',
      {Saved:g.savedPaise,Target:g.targetPaise});
  }
  if(personal) add('personal','Personal agreements','Outstanding principal only. Formal loans and cards are separate.',
    {'You owe':personal.owe,'Owed to you':personal.lent});
  return validate(items);
}
