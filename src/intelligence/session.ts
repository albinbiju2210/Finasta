import type { SQLiteDatabase as DB } from 'expo-sqlite';
import { transaction } from '../core/database/ownership';
import { todayLocal } from '../core/personal';
import { reportSource } from '../core/report-source';
import { localAssistant, type WindowName } from './assistant';
import { actions, normalize, parseCommand, patch, type Draft, type Field, type Kind } from './commands';
import { recognize } from './context';
import { prepare, Prompt, Refusal } from './operations';
import { interpret, type Input } from './language';
import { analysis,type Topic } from './analysis';
import { query } from './queries';
import type { Insight } from './insights';

type Review=Awaited<ReturnType<typeof prepare>>;
type Pending={id:string;original:string;created:number;day:string;draft:Draft;stamp?:string;missing?:Field};
export type Proposal={id:string;created:number;title:string;level:'B'|'C';lines:string[];
  confirm?:string;missing?:Field;choices:{label:string;value:string}[];editable:Field[]};
export type Reply={suggestions?:string[];message?:string;response?:Insight[]|null;proposal?:Proposal;reference?:string};
const editable:Record<Kind,Field[]>={
  expense:['amount','account','date','category','method','description','note'],
  income:['amount','account','date','category','method','description','note'],
  edit:['record','amount','account','date','category','method','description','note'],reverse:['record'],
  transfer:['account','destination','amount','date','description','note'],
  replace:['record','account','destination','amount','date','description','note'],void:['record'],
  budget:['budget','category','amount'],plan:['name','amount','date'],limit:['budget','amount'],
  goal:['name','amount','date'],contribute:['name','amount','date','note'],withdraw:['name','amount','date','note'],
  correct:['name','record','date','amount','note'],borrow:['name','amount','account','date','note'],
  lend:['name','amount','account','date','note'],collect:['record','amount','account','date','interest','note'],
  repay:['record','amount','account','date','interest','note'],emi:['name','account','amount','category','date','override','note'],
  statement:['card','date','due'],cardReverse:['card','record','date'],
  settle:['card','account','amount','date','description'],refund:['card','record','amount','date','description'],
};
const confirmation=(d:Draft)=>actions[d.kind][0]==='B'?'Confirm':'Confirm '+actions[d.kind][1].toLowerCase();
const lifetime=5*60*1000;
function errorText(e:unknown){
  if(e instanceof Refusal)return e.message;
  if(e instanceof Error && /^(This expense belongs|Unlink this receipt|Enter the next custom|Clear the override|No payable installment|Payment date cannot|Allocation exceeds|The overall budget cannot)/.test(e.message))return e.message;
  return 'Could not verify this operation. Check its details in the original screen.';
}

export function createSession(db:DB,clock=Date.now,localDay=todayLocal){
  const reader=localAssistant(db);
  let pending:Pending|undefined, preview:Proposal|undefined;
  let busy=false,generation=0;
  let memory:{at:number;day:string;topic?:Topic;record?:string;account?:string;category?:string;summary?:string}|undefined;
  function remember(data:Partial<NonNullable<typeof memory>>){
    memory={...data,at:clock(),day:localDay()};
  }
  function clear(){pending=undefined;preview=undefined;}
  function reset(){generation++;clear();memory=undefined;}
  function expired(p:Pending){
    const elapsed=clock()-p.created;
    return elapsed<0||elapsed>=lifetime||localDay()!==p.day;
  }
  async function verified<T>(read:(tx:DB)=>Promise<T>){
    return transaction(db,async tx=>{
      if(await reportSource(tx)!=='card_report_entries')throw Error('Unverified data');
      return read(tx);
    });
  }
  async function propose(input:Omit<Pending,'id'>):Promise<Reply>{
    clear();
    const version=generation;
    return verified(async tx=>{
      const key=await tx.getFirstAsync<{id:string}>("SELECT lower(hex(randomblob(16))) id");
      if(!key||generation!==version)throw Error('Session ended');
      const p:Pending={...input,id:key.id,missing:undefined,stamp:undefined};
      const [level,title]=actions[p.draft.kind];
      const view:Proposal={id:p.id,created:p.created,level,title,lines:[],choices:[],editable:editable[p.draft.kind]};
      let message:string;
      try{
        const review=await prepare(tx,p.draft,p.id,p.day);
        p.stamp=review.stamp;
        view.lines=review.lines.filter(Boolean);
        view.confirm=confirmation(p.draft);
        message='Proposal only · '+title+'. Review before confirming.';
      }catch(e){
        if(!(e instanceof Prompt))throw e;
        view.missing=p.missing=e.field;
        view.choices=e.choices;
        message=e.message;
      }
      if(generation!==version||expired(p))throw Error('Expired');
      pending=p;preview=view;
      return {message,proposal:view};
    });
  }
  async function execute(p:Pending):Promise<Reply>{
    const version=generation;
    clear();
    try{
      const reference=await verified(async tx=>{
        const check:Review=await prepare(tx,p.draft,p.id,p.day);
        if(expired(p)||version!==generation||!p.stamp||p.stamp!==check.stamp)
          throw new Refusal('The proposal changed or expired. Start again.');
        return check.run();
      });
      if(version===generation&&['expense','income','edit'].includes(p.draft.kind))
        remember({record:reference,account:p.draft.kind==='expense'?p.draft.account:undefined,category:p.draft.kind==='expense'?p.draft.category:undefined});
      return {reference,message:'Saved · '+actions[p.draft.kind][1]+' · Reference '+reference};
    }catch(e){return {message:'Save not confirmed. Check the record before retrying. '+errorText(e)};}
  }
  async function send(raw:string,window:WindowName='Month to date',expected?:string):Promise<Reply>{
    if(busy)return {message:'Still processing. No second request accepted.'};
    busy=true;
    try{
      let text=normalize(raw);
      const version=generation;
      if(memory&&(memory.day!==localDay()||clock()-memory.at>=lifetime||clock()<memory.at))memory=undefined;
      const p=pending;
      if(expected && expected!==p?.id)return {message:'This preview is no longer current.',proposal:preview};
      if(p&&expired(p)){clear();return {message:'Proposal expired. Nothing submitted.'};}
      if(/^[^:]+:\s*$/.test(raw)&&p)return {message:'Enter a field value first.',proposal:preview};
      if(!text||raw.length>180)return {message:'Enter a shorter command.',proposal:preview};
      if(/^(cancel|discard|no)$/i.test(text)){clear();memory=undefined;return {message:p?'Cancelled · nothing submitted.':'No pending operation.'};}
      if(/^confirm\b/i.test(text)){
        if(raw.includes('?'))return {message:'No confirmation received.',proposal:preview};
        if(!p||!p.stamp)return {message:'No complete proposal to confirm.',proposal:preview};
        if(text.toLowerCase()!==confirmation(p.draft).toLowerCase())
          return {message:'Use “'+confirmation(p.draft)+'” for this specific action.',proposal:preview};
        return await execute(p);
      }
      const follow=text.toLowerCase().replace(/[?]$/,'').match(/^(?:what about|how about|and) (last month|this month|last 30 days)$/);
      if(follow&&memory?.summary){
        text=memory.summary;
        window=follow[1]==='last month'?'Last month':follow[1]==='this month'?'Month to date':'Last 30 days';
      }
      const phrase=/^how much (?:did i spend|have i spent)$/i.test(text)?'spending':
        /^how much loan principal is remaining$/i.test(text)?'loans':
        /^show my savings progress$/i.test(text)?'savings':text;
      if(recognize(phrase)){
        const intent=recognize(phrase);
        memory=undefined;
        if(!p&&(intent==='summary'||intent==='spending'))remember({summary:phrase});
        return {response:await reader.answer(phrase,window),proposal:preview,
          suggestions:intent==='budgets'?['Compare categories']:intent==='savings'?['Savings projections']:['Compare months','Recurring expenses']};
      }
      if(/^(how|what|show|list|find|search|who|why|when|can|is|do|are|and|compare|spending trends?|month over month|recurring|savings projections?)\b/i.test(text)||raw.includes('?')){
        const topic=memory?.topic;
        memory=undefined;
        const result=await verified(tx=>analysis(tx,text,localDay(),topic));
        if(result){
          if(version===generation&&!p&&result.topic)remember({topic:result.topic,category:result.topic.category,record:result.record});
          return {message:result.message,suggestions:result.suggestions,proposal:preview};
        }
        if(follow||/^show (me )?(those|the|these|its) transactions/i.test(text))
          return {message:'Which category? Try “How much did I spend on food this month?”',proposal:preview};
        const r=await verified(tx=>query(tx,text,localDay()));
        return {message:r?.message??'I can answer the suggested questions or search recent transactions.',proposal:preview};
      }
      if(p){
        const changes=patch(raw.trim(),p.day);
        if(!changes && (parseCommand(text,p.day)||/^(if|maybe|actually|suppose|don't|never|instead)\b/i.test(text)))return {message:'Cancel the current proposal before starting another.',proposal:preview};
        const edit=changes??(p.missing?{[p.missing]:text}:undefined);
        if(!edit||Object.keys(edit).some(k=>!editable[p.draft.kind].includes(k as Field)))
          return {message:'Use a listed field, ask a question or cancel.',proposal:preview};
        const draft={...p.draft,...edit};
        if('card' in edit||'name' in edit)delete draft.record;
        return await propose({...p,draft});
      }
      const day=localDay();
      const previous=memory;
      memory=undefined;
      const correction=patch(text,day);
      const target=/^(?:reverse|delete|remove) (?:it|that|the previous one)$/i.test(text);
      if(target||correction){
        if(correction?.record)return {message:'Select a transaction from a new edit or reversal request.'};
        if(!previous?.record)return {message:'Which transaction? Find it in Activity or specify an expense to edit.'};
        return await propose({draft:{kind:target?'reverse':'edit',record:previous.record,...correction},day,original:raw,created:clock()});
      }
      const candidate=interpret(text,day);
      if(candidate.confidence==='clarify')return {message:candidate.reason};
      const draft=parseCommand(text,day,previous?.category);
      if(draft&&draft.kind==='expense'&&/^(?:add )?another\b/i.test(text)&&previous?.account&&!draft.account)
        draft.account=previous.account;
      if(!draft)return {message:'Unsupported locally. Try “Spent 300 on food”, “Show my last five transactions” or “Create a savings goal of 25000”.'};
      return await propose({draft,day,original:raw,created:clock()});
    }catch(e){clear();return {message:errorText(e)+' No proposal is active.'};}
    finally{busy=false;}
  }
  function input(request:Input,window?:WindowName,expected?:string){
    if(request.source!=='text'&&/^confirm\b/i.test(request.text.trim()))
      return Promise.resolve<Reply>({message:'Use the on-screen confirmation.',proposal:preview});
    return send(request.text,window,expected);
  }
  return {send,input,reset};
}
