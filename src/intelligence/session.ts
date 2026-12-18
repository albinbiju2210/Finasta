import type { SQLiteDatabase as DB } from 'expo-sqlite';
import { transaction } from '../core/database/ownership';
import { todayLocal } from '../core/personal';
import { reportSource } from '../core/report-source';
import { localAssistant, type WindowName } from './assistant';
import { actions, unclearAction, unclearAmount, foreignCurrency, cardIntent, normalize, parseCommand, patch, type Draft, type Field, type Kind } from './commands';
import { resolveRange } from './report-range';
import type { Period } from './period';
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
  let memory:{at:number;day:string;topic?:Topic;record?:string;account?:string;category?:string;summary?:string;range?:Period;selected?:WindowName;merchant?:string;listing?:string}|undefined;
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
        remember({record:reference,merchant:p.draft.description,account:p.draft.kind==='expense'?p.draft.account:undefined,category:p.draft.kind==='expense'?p.draft.category:undefined});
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
      function block(message:string):Reply{
        if(p?.stamp){
          clear();memory=undefined;
          return {message:message+' Previous review discarded. Restate the full instruction.'};
        }
        if(p&&preview){
          p.stamp=undefined;
          preview={...preview,confirm:undefined,lines:[]};
          return {message:message+' Review blocked. Correct the field or cancel.',proposal:preview};
        }
        memory=undefined;
        return {message};
      }
      if(foreignCurrency(raw))return block('INR only. Restate the amount in rupees without foreign currency.');
      if(/^[^:]+:\s*$/.test(raw)&&p)return block('Enter a field value first.');
      if(!text||raw.length>180)return block('Enter a shorter command.');
      if(/^(cancel|discard|no)$/i.test(text)){clear();memory=undefined;return {message:p?'Cancelled · nothing submitted.':'No pending operation.'};}
      if(/^confirm\b/i.test(text)){
        if(raw.includes('?'))return block('No confirmation received.');
        if(!p||!p.stamp)return {message:'No complete proposal to confirm.',proposal:preview};
        if(text.toLowerCase()!==confirmation(p.draft).toLowerCase()){
          if(!/^confirm$/i.test(text))return block('Confirmation did not match.');
          return {message:'Use “'+confirmation(p.draft)+'” for this specific action.',proposal:preview};
        }
        return await execute(p);
      }
      const question=/^(how|what|show|list|find|search|who|why|when|can|is|do|are|and|compare|spending trends?|month over month|recurring|savings projections?|expenses|spending|income vs expenses|cash flow)\b/i.test(text);
      if(p&&(/[?]/.test(text)&&!question&&!recognize(text)||/\b(?:actually|change|instead|correct|update|edit|make|amount|replace|use)\b/i.test(text)&&question))
        return block('Restate the correction as a single instruction.');
      if(question||recognize(text)||raw.includes('?')){
        const day=localDay();
        const previous=memory?.selected===window?memory:undefined;
        const follow=/^(?:what about|how about|and|show (?:the )?previous month)\b/i.test(text);
        const drill=/^(?:show|list)(?: me)? (?:the|those|these|its) transactions\b/i.test(text);
        let resolved;
        try{
          resolved=resolveRange(text,day,window,follow||drill?previous?.range:undefined);
        }catch{return block('Use a single valid period, for example last 7 days or YYYY-MM-DD to YYYY-MM-DD.');}
        const {range,explicit}=resolved;
        text=resolved.text;
        if(follow&&explicit&&/^(what about|how about|and|show the|show)$/.test(text)){
          if(previous?.topic)text='how much did i spend on '+previous.topic.category;
          else if(previous?.summary)text=previous.summary;
          else if(previous?.listing)text=previous.listing;
          else return {message:'Which category or report?',proposal:preview};
        }
        const phrase=/^how much (?:did i spend|have i spent)$/i.test(text)?'spending':
          /^how much loan principal is remaining$/i.test(text)?'loans':
          /^show my savings progress$/i.test(text)?'savings':text;
        const intent=recognize(phrase);
        if(intent){
          if(explicit&&intent!=='summary'&&intent!=='spending')return block('This summary only supports the current snapshot.');
          const response=await reader.answer(phrase,window,range);
          if(!p&&version===generation){
            memory=undefined;
            if(intent==='summary'||intent==='spending')remember({summary:phrase,range,selected:window});
          }
          return {response,proposal:preview,suggestions:intent==='budgets'?['Compare categories']:intent==='savings'?['Savings projections']:['Compare months','Recurring expenses']};
        }
        if(explicit&&/recurring|savings projections?|statements?|budget|excess/.test(text))
          return block('This report has a fixed period. Ask without a date.');
        const result=await verified(tx=>analysis(tx,text,day,range,previous?.topic));
        if(result){
          if(version===generation&&!p){
            memory=undefined;
            if(result.topic)remember({topic:result.topic,category:result.topic.category,record:result.record,range,selected:window});
          }
          return {message:result.message,suggestions:result.suggestions,proposal:preview};
        }
        if(drill&&!previous?.listing)return {message:'Which category? Try “How much did I spend on food this month?”',proposal:preview};
        if(drill&&previous?.listing)text=previous.listing;
        const r=await verified(tx=>query(tx,text,day,range));
        if(r&&!p&&version===generation){
          memory=undefined;
          if(/transactions?|^find /.test(text))remember({record:r.record,range,listing:text,selected:window});
        }
        if(!r&&p)return block('I could not interpret that change.');
        if(!r&&memory){
          // Preserve a read topic but drop any implicit write target.
          memory={...memory,record:undefined,category:undefined,account:undefined,merchant:undefined};
        }
        return {message:r?.message??'Try a supported question. Your previous report is still available.',proposal:preview};
      }
      if(p){
        if(/^change (?:the )?amount$/i.test(text)&&editable[p.draft.kind].includes('amount'))
          return await propose({...p,draft:{...p.draft,amount:''}});
        const changes=patch(raw.trim().replace(/that transaction/i,'it'),p.day);
        if(!changes && (parseCommand(text,p.day)||/^(if|maybe|actually|suppose|don't|never|instead)\b/i.test(text)))return block('Cancel before starting another action.');
        const edit=changes??(p.missing?{[p.missing]:text}:undefined);
        if(!edit||Object.keys(edit).some(k=>!editable[p.draft.kind].includes(k as Field)))
          return block('Use a listed field.');
        const draft={...p.draft,...edit};
        if('amount' in edit&&draft.mixed)delete draft.interest;
        if('card' in edit||'name' in edit)delete draft.record;
        return await propose({...p,draft});
      }
      const day=localDay();
      const previous=memory;
      memory=undefined;
      if(!/^(reverse|void|delete|edit|correct)\b/i.test(text)&&cardIntent(text)==='ambiguous')return {message:'Is this a card purchase, a payment toward a card bill or a refund? Restate the action and amount.'};
      if(/^change (?:the )?amount$/i.test(text)&&previous?.record)
        return await propose({draft:{kind:'edit',record:previous.record},day,original:raw,created:clock()});
      const correction=patch(text.replace(/that transaction/i,'it'),day);
      const target=/^(?:reverse|delete|remove) (?:it|that|that transaction|the previous one)$/i.test(text);
      if(target||correction){
        if(correction?.record)return {message:'Select a transaction from a new edit or reversal request.'};
        if(!previous?.record)return {message:'Which transaction? Find it in Activity or specify an expense to edit.'};
        return await propose({draft:{kind:target?'reverse':'edit',record:previous.record,...correction},day,original:raw,created:clock()});
      }
      const candidate=interpret(text,day);
      if(candidate.confidence==='clarify')return {message:candidate.reason};
      if(unclearAmount(candidate.text))return {message:'Which INR amount? Use digits and an explicit action, for example Spent ₹300 on food.'};
      if(unclearAction(candidate.text))return {message:'Which action do you mean? Specify the movement, account and INR amount separately.'};
      const draft=parseCommand(text,day,previous?.category);
      if(draft&&draft.kind==='expense'&&/^(?:add )?another\b/i.test(text)&&previous?.account&&!draft.account)
        draft.account=previous.account;
      if(draft?.kind==='expense'&&/^(?:add )?another one$/i.test(text)&&previous?.merchant)draft.description=previous.merchant;
      if(!draft)return {message:'Which financial action do you mean? Unsupported locally. Try “Spent 300 on food”, “Show my last five transactions” or “Create a savings goal of 25000”.'};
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
