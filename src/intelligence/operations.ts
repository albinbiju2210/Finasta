import type { SQLiteDatabase as DB } from 'expo-sqlite';
import { getActiveAccounts } from '../core/account-management';
import { amountInput, loadActivity, removeEntry, saveEntry, validate } from '../components/transaction-model';
import { catalog, room, saveAllocation } from '../components/budget-model';
import { details, reviewPayment } from '../components/commitment-model';
import { getAccountTransfers, replaceAccountTransfer, voidAccountTransfer } from '../core/account-transfers';
import { getAccountBalances } from '../core/account-balances';
import { createBudget, getBudgetPeriodSummary, listBudgetPeriods, updateBudgetDefinition } from '../core/budget-workflows';
import { readCard } from '../core/card-service';
import { requireOpenSpending } from '../core/closed-spending';
import { isValidDateOnly } from '../core/emi-dates';
import { checkEntry, methods } from '../core/journal';
import { overview, paise, post, prepareCommand, type Command } from '../core/personal';
import { checkTimeline, adjustSaving, createSavingsGoal, listSavingsGoals, recordSavingsContribution, savingHistory } from '../core/savings-goals';
import { acknowledgeSubmission, commitOnce, outstanding, reserve, type Submission } from '../core/submissions';
import { actions, amount, type Draft, type Field } from './commands';

export const rupees=(n:number|null)=>n===null?'Unknown':(n<0?'−':'')+'₹'+amountInput(Math.abs(n));
export class Prompt extends Error {
  constructor(public field:Field, question:string, public choices:{label:string;value:string}[]=[]){super(question);}
}
export class Refusal extends Error {}
function reject(reason:string):never {throw new Refusal(reason);}
function need(key:Field, question:string):never {throw new Prompt(key,question);}
export const same=(a:string,b?:string)=>a.toLowerCase().trim()===b?.toLowerCase().trim();
export function pick<T extends {id:string;name:string}>(rows:T[],value:string|undefined,key:Field,label:string,auto=false) {
  if(!rows.length)reject('No eligible '+label+' found. Check the related screen.');
  const exact=rows.filter(r=>r.id===value || same(r.name,value));
  if(exact.length===1)return exact[0];
  if(!value && auto && rows.length===1)return rows[0];
  throw new Prompt(key,'Which '+label+'? Choose a match or enter its exact name.',
    rows.slice(0,12).map(r=>({label:r.name+(rows.some(x=>x.id!==r.id&&same(x.name,r.name))?' · '+r.id.slice(-6):''),value:r.id})));
}

async function submit(db:DB,command:Submission){
  if(await outstanding(db,command.kind,command.kind==='card'?command.input.card:undefined))
    reject('Resolve the existing submission in its original screen first.');
  const ticket=await reserve(db,command);
  const result=await commitOnce(db,ticket);
  await acknowledgeSubmission(db,{...ticket,result});
  return result;
}

export async function prepare(db:DB,d:Draft,id:string,today:string) {
  const kind=d.kind;
  const raw=d.amount;
  const n=amount(raw);
  if(raw!==undefined && !n)need('amount','Enter a positive amount in rupees, with at most two decimal places.');
  const value=()=>n??need('amount','How much in rupees?');
  const date=d.date||today;
  if(!isValidDateOnly(date)||date>today)need('date','Enter a valid posting date through today (YYYY-MM-DD).');
  const note=d.note??'';
  function action(lines:string[], state:unknown, run:()=>Promise<string>) {
    const [level,title]=actions[kind];
    return {title,level,lines,stamp:JSON.stringify([d,lines,state]),run};
  }
  const accounts=(await getAccountBalances(db)).filter(a=>!a.archived_at);
  const liquid=accounts.filter(a=>a.type!=='credit');
  function account(key:'account'|'destination'='account'){
    return pick(liquid,d[key],key,key==='account'?'account':'destination account');
  }
  const categories=()=>db.getAllAsync<{id:string;name:string}>("SELECT id,name FROM categories WHERE type='expense' ORDER BY name");
  if(['expense','income','edit','reverse'].includes(kind)){
    // Exact keys can use the existing entry projection without loading unrelated movements.
    // Keep full matching for free text and display labels, including duplicate labels.
    const target=d.record&&!d.record.includes(' · ')?{ordinaryId:d.record}:undefined;
    const data=kind==='edit'||kind==='reverse'?await loadActivity(db,target):{
      accounts:await getActiveAccounts(db),entries:[],historical:[],preferred:'',
      categories:await db.getAllAsync<{id:string;name:string;type:'income'|'expense'}>('SELECT id,name,type FROM categories ORDER BY name'),
    };
    const rows=data.entries.filter(r=>!r.payment_count&&!r.personal_label&&!r.card_kind&&!r.archived_at &&
      (!d.on||d.on===r.occurred_at.slice(0,10)) && (!d.filter||d.filter===r.type) &&
      (!d.find||[r.description,r.category_name].join(' ').toLowerCase().includes(d.find.toLowerCase())));
    const choices=rows.map(r=>({id:r.id,name:[r.description,r.account_name,r.occurred_at.slice(0,10),rupees(r.amount_paise)].join(' · '),row:r}));
    const selected=kind==='edit'||kind==='reverse'?pick(choices,d.record,'record','transaction',!!d.find):undefined;
    const old=selected?.row;
    if(old&&accounts.find(a=>a.id===old.account_id)?.type==='credit')reject('Use Accounts for card corrections.');
    if(old)await checkEntry(db,old.id,old.revision);
    if(old&&kind==='reverse'){
      if(n&&n!==old.amount_paise)reject('Amount differs from the selected record.');
      await requireOpenSpending(db,undefined,old.id);
      return action([selected!.name,old.type+' · '+old.id,'Remove the posting and retain its history.'],old,async()=>{
        await removeEntry(db,old,old.revision);return old.id;
      });
    }
    const type=old?.type??(kind==='income'?'income':'expense');
    const a=pick(d.creditPurchase?accounts.filter(a=>a.type==='credit'):type==='income'?liquid:accounts,d.account||old?.account_id,'account',d.creditPurchase?'credit card':'posting account');
    const candidates=data.categories.filter(c=>c.type===type);
    const category=pick(candidates,d.category||old?.category_id||undefined,'category',type+' category');
    const entered=d.method??old?.payment_method??'';
    const method=entered?methods.find(m=>same(m,entered)):a.type==='credit'?'Credit card':'';
    if(method===undefined || (method==='Credit card')!==(a.type==='credit'))
      throw new Prompt('method','Choose a compatible payment method.',methods.filter(m=>(m==='Credit card')===(a.type==='credit')).map(label=>({label,value:label})));
    const input=validate({type,amount:amountInput(n??old?.amount_paise??value()),account:a.id,category:category.id,
      date:d.date||old?.occurred_at.slice(0,10)||today,description:d.description??old?.description??category.name,
      notes:d.note??old?.notes??'',paymentMethod:method,reason:'Confirmed in FINASTA AI'},data,old);
    if(typeof input==='string')reject(input);
    if(old&&a.type==='credit')reject('Reverse the ordinary entry first and review a new card purchase.');
    if(type==='expense')await requireOpenSpending(db,input.occurredAt,old?.id);
    if(old&&!n&&!d.method&&!d.date&&!d.account&&!d.category&&d.note===undefined&&!d.description)
      need('amount','What should change? Enter the new amount or use note:, method: or date:.');
    const duplicate=!old&&await db.getFirstAsync(`SELECT id FROM transactions WHERE type=? AND account_id=? AND category_id=? AND amount_paise=?
      AND substr(occurred_at,1,10)=? LIMIT 1`,type,a.id,category.id,input.amountPaise,input.occurredAt.slice(0,10));
    return action([...(duplicate?['Possible duplicate · same account, category, amount and day. Confirm only if separate.']:[]),...(selected?['Before · '+selected.name+' · '+selected.id]:[]),
      type+' · '+rupees(input.amountPaise)+' · '+input.occurredAt.slice(0,10),a.name+' · '+category.name,
      input.description,method,input.notes??''].filter(Boolean),[input,old],async()=>{
      if(!old)return submit(db,{kind:'entry',input});
      await saveEntry(db,input,old);return old.id;
    });
  }
  if(kind==='transfer'||kind==='replace'||kind==='void'){
    const list=kind==='transfer'?[]:(await getAccountTransfers(db)).filter(r=>r.status==='posted'&&(!d.on||r.occurred_at.startsWith(d.on)))
      .map(r=>({id:r.id,name:r.source_account_name+' → '+r.destination_account_name+' · '+rupees(r.amount_paise)+' · '+r.occurred_at.slice(0,10),row:r}));
    const old=kind==='transfer'?undefined:pick(list,d.record,'record','posted transfer');
    if(old&&kind==='void'){
      if(n&&n!==old.row.amount_paise)reject('Amount differs from the selected transfer.');
      return action([old.name,old.id,'Void both sides.'],old,async()=>{await voidAccountTransfer(db,old.id);return old.id;});
    }
    const from=pick(liquid,d.account||old?.row.source_account_id,'account','source account');
    const to=pick(liquid.filter(a=>a.id!==from.id),d.destination||old?.row.destination_account_id,'destination','destination account');
    const input={sourceAccountId:from.id,destinationAccountId:to.id,amountPaise:value(),
      occurredAt:d.date||old?.row.occurred_at||today,description:d.description||old?.row.description||'Transfer',notes:d.note??old?.row.notes??''};
    return action([...(old?['Before · '+old.name,old.id]:[]),from.name+' → '+to.name,rupees(value())+' · '+input.occurredAt.slice(0,10),
      input.description,input.notes],[old,input],()=>old?replaceAccountTransfer(db,old.id,input):submit(db,{kind:'transfer',input}));
  }
  if(kind==='goal'){
    const name=d.name?.trim()||need('name','What should the goal be called?');
    const input={name,targetAmountPaise:value(),startDate:date};
    if((await listSavingsGoals(db)).some(g=>same(g.name,name)))reject('Goal already exists. Use a different name.');
    return action([name,'Target · '+rupees(value()),date],input,()=>createSavingsGoal(db,input));
  }
  if(kind==='contribute'||kind==='withdraw'||kind==='correct'){
    const g=pick((await listSavingsGoals(db)).filter(g=>!g.archived&&g.status!=='cancelled'&&(kind!=='contribute'||g.status==='active')),d.name,'name','savings goal');
    const old=kind==='correct'?pick((await savingHistory(db,g.id)).filter(r=>!r.previous&&!r.reversed&&r.amount_paise>0&&(!d.on||r.contributed_at.startsWith(d.on)))
      .map(r=>({...r,name:r.contributed_at+' · '+rupees(r.amount_paise)+' · '+(r.notes??'')})),d.record,'record','contribution'):undefined;
    const day=d.date||old?.contributed_at.slice(0,10)||today;
    if(day<g.start_date)need('date','Use a date on or after '+g.start_date);
    if(kind==='withdraw'&&value()>g.contributed_paise)need('amount','Amount exceeds tracked savings. Enter a smaller amount.');
    const notes=d.note??old?.notes??'';
    const history=await savingHistory(db,g.id);
    checkTimeline([...history.filter(x=>x.id!==old?.id),{id,amount_paise:kind==='withdraw'?-value():value(),contributed_at:day,notes}]);
    return action([g.name,'Tracking only · no cash movement',...(old?['Before · '+old.name,old.id]:[]),
      rupees(value())+' · '+day,notes],[g,old],async()=>{
      if(kind==='contribute')await recordSavingsContribution(db,{goalId:g.id,request:id,amountPaise:value(),contributedAt:day,notes});
      else await adjustSaving(db,{goalId:g.id,day,request:id,notes,amount:value(),expected:g.contributed_paise,previousId:old?.id});
      return id;
    });
  }
  if(kind==='borrow'||kind==='lend'||kind==='repay'||kind==='collect'){
    const opening=kind==='borrow'||kind==='lend';
    const side=kind==='borrow'||kind==='repay'?'owe':'lent';
    const ledger=await overview(db);
    const person=opening?d.name?.trim()||need('name','Who is the other person?'):d.name;
    const list=ledger[side].list.filter(r=>!r.archived&&r.outstanding>0&&(!person||same(r.name,person)))
      .map(r=>({...r,name:r.name+' · '+rupees(r.outstanding)+' · '+r.opened}));
    const existing=opening?undefined:pick(list,d.record,'record',side==='lent'?'receivable':'borrowing',!!person);
    const total=value();
    if(d.mixed&&!d.interest?.trim())need('interest','Of '+rupees(total)+' paid, how much was interest? Enter the exact amount.');
    const selectedAccount=d.mixed?undefined:account();
    if(!opening&&!d.interest?.trim())need('interest','How much of this total is interest? Enter 0 for principal only.');
    let interest=0;
    try{interest=d.interest && !/^0(?:\.0{1,2})?$/.test(d.interest)?amount(d.interest)??need('interest','Enter interest in rupees.'):paise('0');}catch{need('interest',d.mixed?'Enter the exact interest component in rupees.':'Enter interest in rupees, including 0.');}
    if(d.mixed&&(interest<=0||interest>=total))need('interest','Enter interest between zero and the total for a mixed payment.');
    if(interest>total||opening&&interest)need('interest','Check the interest component.');
    const a=selectedAccount??account();
    const principal=total-interest;
    if(existing&&principal>existing.outstanding)need('amount','Principal exceeds outstanding. Enter a smaller total.');
    const common={key:id,date,notes:note,principal,interest,account:a.id};
    const cmd:Command=existing?{...common,action:'pay',agreement:existing.id,version:existing.version}:
      {...common,action:'open',side,name:person!};
    prepareCommand(cmd);
    return action([existing?.name??'New agreement · '+person,a.name+' · '+date,
      (kind==='borrow'||kind==='collect'?'Receive ':'Pay ')+rupees(total),
      'Principal '+rupees(principal)+' · Interest '+rupees(interest),note],cmd,()=>post(db,cmd));
  }
  if(kind==='emi'){
    const loans=await db.getAllAsync<{id:string;name:string}>("SELECT id,name FROM financial_commitments WHERE commitment_type='emi' AND is_active=1");
    const loan=pick(loans,d.name,'name','active EMI');
    const detail=await details(db,loan.id);
    const a=account(),category=pick(await categories(),d.category,'category','expense category');
    const reviewed=reviewPayment(detail,{accountId:a.id,categoryId:category.id,date,amount:amountInput(value()),notes:note,override:d.override??''});
    await requireOpenSpending(db,date);
    return action([loan.name+' · '+a.name+' · '+category.name,date+' · '+rupees(value()),
      'Principal '+rupees(reviewed.principalPaidPaise),'Interest '+rupees(reviewed.interestPaidPaise),
      'Unapplied '+rupees(reviewed.unappliedPaise),d.override??'',note],reviewed.request,async()=>(await reviewed.save(db)).paymentId);
  }
  if(kind==='refund'||kind==='settle'||kind==='cardReverse'||kind==='statement'){
    const card=pick(accounts.filter(a=>a.type==='credit'),d.card,'card','credit card');
    const {book}=await readCard(db,card.id);
    if(kind==='statement'){
      if(d.due&&(!isValidDateOnly(d.due)||d.due<date))need('due','Use a due date on or after closing.');
      if(book.statements.some(s=>s.day===date))reject('A statement already exists for this closing date.');
      const input={card:card.id,action:'statement' as const,amountPaise:0,occurredAt:date,
        description:'Statement',due:d.due};
      return action([card.name,'Closing '+date,'Due '+(d.due||'unknown'),'No funds moved'],[input,book.rows.length],
        ()=>submit(db,{kind:'card',input}));
    }
    if(kind==='cardReverse'){
      const parent=pick(book.rows.filter(r=>['purchase','payment','refund'].includes(r.kind)&&
        (d.find==='event'||r.kind===d.find)&&!r.linked&&!book.voided.has(r.id)&&!book.refunded.get(r.id))
        .map(r=>({...r,name:[r.kind,r.description,r.day,rupees(r.amount),r.cash_name].filter(Boolean).join(' · ')})),
        d.record,'record','intact card event');
      if(date<parent.day)need('date','Reversal must not precede the original.');
      if(parent.kind!=='payment')await requireOpenSpending(db,date);
      if(parent.kind==='purchase'||parent.kind==='refund')await requireOpenSpending(db,parent.day);
      const input={card:card.id,action:'reverse' as const,amountPaise:parent.amount,occurredAt:date,
        original:parent.id,description:'Reverse '+parent.kind};
      return action([card.name,parent.name,parent.id,'Reverse on '+date],[input,book.rows.length],
        ()=>submit(db,{kind:'card',input}));
    }
    const a=kind==='settle'?account():undefined;
    const original=kind==='refund'?pick(book.rows.filter(r=>r.kind==='purchase'&&!r.linked&&!book.voided.has(r.id))
      .map(r=>({...r,name:r.description+' · '+rupees(r.amount)+' · '+r.day})),d.record,'record','original card purchase'):undefined;
    if(a&&(book.balance===null||value()>book.balance))reject('Check the known outstanding balance in Accounts.');
    if(original&&value()>original.amount-(book.refunded.get(original.id)??0))need('amount','Refund exceeds the remaining purchase.');
    if(original&&date<original.day)need('date','Refund cannot precede the purchase.');
    if(original)await requireOpenSpending(db,date);
    const input={card:card.id,action:original?'refund' as const:'payment' as const,amountPaise:value(),
      occurredAt:date,funding:a?.id,original:original?.id,description:d.description||actions[kind][1]};
    return action([card.name,original?.name??'From '+a?.name,rupees(value())+' · '+date,input.description,
      'Outstanding before · '+rupees(book.balance)], [input,book.rows.length],()=>submit(db,{kind:'card',input}));
  }
  const plans=await catalog(db);
  if(kind==='plan'){
    const name=d.name?.trim()||need('name','Name this overall monthly budget.');
    if(plans.some(b=>same(b.name,name)))reject('A budget with this name exists. Use change overall budget limit.');
    const input={name,periodType:'monthly' as const,startDate:d.date||today.slice(0,8)+'01',totalLimitPaise:value()};
    return action([name,rupees(value()),'Repeats monthly from '+input.startDate+' · no rollover'],input,()=>createBudget(db,input));
  }
  if(kind!=='budget'&&kind!=='limit')reject('Unsupported operation.');
  const b=pick(plans.filter(p=>!!p.is_active),d.budget,'budget','active budget',true);
  const period=(await listBudgetPeriods(db,b.id)).find(p=>p.status==='active'&&p.period_start<=today&&p.period_end>=today);
  if(!period)reject('Open Budgets to review the current period first.');
  const summary=await getBudgetPeriodSummary(db,period.id);
  if(!summary)reject('Budget unavailable.');
  const children=summary.allocations.filter(a=>a.categoryId&&a.id).map(a=>({
    id:a.id!,name:a.name,limit_paise:a.limitPaise,category_id:a.categoryId,
  }));
  if(kind==='limit'&&room(children,value())<0)need('amount','The overall limit must cover all category allocations.');
  const term='Current and future limits · '+b.name+' · '+period.period_start+' to '+period.period_end;
  if(kind==='limit')return action([term,'Overall '+rupees(summary.overallLimitPaise)+' → '+rupees(value())],
    [b,summary],async()=>{await updateBudgetDefinition(db,{budgetId:b.id,name:b.name,totalLimitPaise:value(),rolloverMode:b.rollover_mode});return b.id;});
  const c=pick(await categories(),d.category,'category','budget category');
  const old=summary.allocations.find(x=>x.categoryId===c.id);
  if(value()>room(children,summary.overallLimitPaise,old?.id??undefined))need('amount','This exceeds the available base budget. Enter a smaller amount.');
  return action([term,c.name+' · '+(old?rupees(old.limitPaise):'Unallocated')+' → '+rupees(value())],
    [b,c,summary],async()=>{await saveAllocation(db,b.id,period.id,c.id,value(),old?.id??undefined);return b.id;});
}
