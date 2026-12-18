import { parseAmount } from '../components/transaction-model';
import { interpret,relativeDates } from './language';
import { shift } from './period';

export const actions = {
  expense:['B','Add expense'], income:['B','Add income'], edit:['C','Edit transaction'],
  reverse:['C','Reverse transaction'], transfer:['B','Record transfer'],
  replace:['C','Correct transfer'], void:['C','Reverse transfer'],
  budget:['C','Set category budget'], plan:['B','Create monthly budget'], limit:['C','Change budget limit'],
  goal:['B','Create savings goal'], contribute:['B','Add contribution'],
  withdraw:['C','Withdraw savings'], correct:['C','Correct contribution'],
  borrow:['B','Record borrowing'], lend:['B','Record lending'],
  collect:['B','Record collection'], repay:['B','Record repayment'],
  emi:['B','Record EMI payment'], cardReverse:['C','Reverse card event'],statement:['C','Record card statement'],
  settle:['C','Record card settlement'], refund:['C','Record card refund'],
} as const;
export type Kind=keyof typeof actions;
export const fields=['amount','date','account','destination','category','description','method','note',
  'name','record','interest','card','budget','override','due'] as const;
export type Field=typeof fields[number];
export type Draft={kind:Kind; find?:string; on?:string; creditPurchase?:boolean; mixed?:boolean; filter?:'income'|'expense'} & Partial<Record<Field,string>>;

// Reject currency before extracting numeric substrings, including on follow-up turns.
export function foreignCurrency(text:string){
  const clean=text.normalize('NFKC').replaceAll('₹','');
  return /[$¢£¤¥₿֏؋৳฿៛\u20a0-\u20cf﷼]|(?:^|[^a-z])(?:usd|eur|gbp|aud|cad|nzd|aed|jpy|cny|chf|hkd|sgd|sar|qar|omr|kwd|bhd|myr|krw|pkr|npr|lkr|bdt|thb|idr|php|vnd|rub|brl|mxn|zar|dkk|sek|nok|twd|kes|ngn|ils|pln|usdt|btc|eth|dollars?|bucks?|quid|pesetas?|sterlings?|florins?|rupees? (?:nepalese|pakistani)|euros?|pounds?|sterling|yen|yuan|dirhams?|riyals?|rials?|dinars?|pesos?|francs?|taka|baht|won|bitcoins?|cents?)(?![a-z])/iu.test(clean);
}
export function cardIntent(s:string){
  if(!/\bcard\b/i.test(s)||!/^(i )?(pay|paid|spent|bought|made|record|settle|refund|received|purchased|charged|add)\b/i.test(s))return;
  if(/\bstatement\b/i.test(s))return;
  const refund=/\brefund(?:ed)?\b/i.test(s);
  const purchase=/\b(purchase|bought|spent|purchased|charged)\b|\b(?:with|using|via) (?:my |a )?(?:credit )?card\b/i.test(s);
  const settlement=/\b(bill|settle|settlement|towards?|dues?|pay off|paid off)\b/i.test(s);
  if(refund)return settlement?'ambiguous':'refund';
  if(purchase&&settlement)return 'ambiguous';
  return purchase?'purchase':settlement?'settle':'ambiguous';
}

export function amount(raw='') {
  const s=raw.trim().replace(/^(?:₹|rs\.?|inr)\s*/i,'');
  if(!/^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d{1,2})?$/.test(s))return null;
  return parseAmount(s.replaceAll(',',''));
}
export function dayOf(text:string,day:string){
  return /yesterday/i.test(text)?shift(day,-1):text.match(/\b\d{4}-\d\d-\d\d\b/)?.[0]??day;
}
export function normalize(text:string) {
  return text.trim().replace(/’/g,"'").replace(/[.!]+$/,'').replace(/\b(spnet|spnt|spendd)\b/ig,'spent')
    .replace(/\b(expence|expnse)\b/ig,'expense').replace(/\b(tranfer|transfr)\b/ig,'transfer')
    .replace(/\bsalery\b/ig,'salary').replace(/\bborowed\b/ig,'borrowed');
}
const money=/((?:₹|rs\.?|inr)?\s*\d[\d,]*(?:\.\d+)?)/gi;
const dateWords=/\b(?:today|yesterday|on \d{4}-\d\d-\d\d|\d{4}-\d\d-\d\d)\b/gi;

// Amounts can be followed by grammar words, not arbitrary currency units.
// Run on normalized number words too. Dates and opaque record keys are not money.
export function unclearAmount(text:string){
  const value=text.replace(dateWords,' ').replace(/\s+note:.+$/i,'').trim();
  const part=value.match(money)?.[0];
  if(!part)return false;
  const start=value.indexOf(part);
  const before=value.slice(0,start).trim();
  const after=value.slice(start+part.length).trim();
  if(after && !/^(?:on|at|for|from|to|into|with|via|using|of|this month|towards?|including|includes?|interest|principal|received|salary|income|expense|inclusive|plus|incl\.?|card|emi)\b/i.test(after)
    && !/^(?:fuel|food) expense$/i.test(after))return true;
  if(/^(?:i )?(?:spent|paid|received|earned|expense|borrowed|borrow|lent|lend|repaid|repay|transfer|refund|add)\b/i.test(before)
    && !/^(?:i )?(?:spent|paid|received|earned|expense|borrowed|borrow|lent|lend|repaid|repay|transfer|refund|add)(?: another| back| salary| income| interest(?: only)?| only interest| a refund)?$/i.test(before)
    && !/\b(?:goal|budget|emi|savings?|card|refund|purchase|bill|interest|salary|income|expense)\b/i.test(before))return true;
  return false;
}

export function unclearAction(text:string){
  return /\b(?:fronted|spotted|floated|loaned|iou|advances?|credit purchase|credit bill|cardless|spot me|payback|payoff|reimburs\w*|cashback|chargeback|instal+ments?|apr|yield|finance charges?|wire[d]?|remitt\w*|shifted|moved|set aside|stashed|top[p -]*up|put away|principal|lent out|paid off loan|borrowings?|lending|repayment|repaid me|paying back)\b/i.test(text)
    || /\b(?:borrow(?:ed)?|lend|lent)\b.*\binterest\b/i.test(text)
    || /\b(?:card|emi|refund|settlement)\b.*\binterest\b|\binterest\b.*\b(?:card|emi|refund|settlement)\b/i.test(text)
    || /\b(?:transfer|borrowed|lent|repaid)\b.*\b(?:savings goal|card|refund|emi)\b/i.test(text);
}
export function parseCommand(input:string,day:string,previousCategory?:string):Draft|undefined {
  if(foreignCurrency(input))return;
  let text=interpret(normalize(input),day).text;
  if(!text || /[?;]|\b(if|maybe|not|never|hypothetically|suppose|pretend|unless|considering|tomorrow|next|last month|last week|could|would|might|should|please don't|or|and|instead|hypothetical|plan to)\b/i.test(text)) return;
  if(unclearAmount(text)||unclearAction(text))return;
  const note=text.match(/\s+note:\s*(.+)$/i);
  if(note)text=text.slice(0,note.index);
  const dates=text.match(dateWords)??[];
  if(dates.length>1)return;
  const on=dates.length?dayOf(text,day):undefined;
  text=text.replace(dateWords,' ').replace(/\s+/g,' ').trim();
  const numbers=text.match(money)??[];
  if(/\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|ago|tomorrow|tonight|later)\b/i.test(text))return;
  if(numbers.length>1 || /(?:^|\s)\.\d|[-+]\s*₹?\s*\d|\d[a-z]|\.\d+\./i.test(text))return;
  const value=numbers[0]?.trim();
  if(value && !amount(value))return;
  const d:Omit<Draft,'kind'>={amount:value,note:note?.[1]};
  const account=text.match(/\s+(?:using|from|into|via)\s+(?:my )?(.+?)(?: account)?$/i);
  const tail=(s:string)=>s.replace(money,' ').replace(/\b(my|the|a|on|for|of|to|another|received|expense|income|transaction|transactions|this month)\b/gi,' ').replace(/\s+/g,' ').trim();
  const make=(kind:Kind,extra:Partial<Draft>={}):Draft=>({...d,kind,date:on,...extra});
  if(/\b(?:invest|donate|send money|schedule|recurring|tomorrow|next week|last year)\b/i.test(text))return;
  if(/^reverse (?:my )?(?:credit )?card (?:event|purchase|refund|payment)$/i.test(text)&&!value)
    return make('cardReverse',{find:text.split(' ').at(-1)?.toLowerCase()});
  if(/^(?:record|add) (?:a )?(?:credit )?card statement$/i.test(text)&&!value)return make('statement');
  const change=/^(change|correct|edit|update|delete|reverse|void|remove)\b/i.test(text);
  const reverse=/^(delete|reverse|void|remove)\b/i.test(text);
  if(change && !/budget/i.test(text)){
    if(/\b(emi|refund|card|loan|debt|payment|interest)\b/i.test(text))return;
    const find=tail(text.replace(/^\w+\s+/,'').replace(/'s|\b(transfer|duplicate|contribution)\b/gi,''));
    if(/contribution/i.test(text))return reverse?undefined:make('correct',{date:undefined,on,find});
    if(/transfer/i.test(text))return make(reverse?'void':'replace',{date:undefined,on,find});
    return make(reverse?'reverse':'edit',{date:undefined,on,find,filter:/\bexpense\b/i.test(text)?'expense':/\bincome\b/i.test(text)?'income':undefined});
  }
  const transfer=text.match(/^transfer\b.*?\bfrom (.+?) to (.+)$/i);
  if(transfer)return make('transfer',{account:transfer[1],destination:transfer[2]});
  if(/^transfer\b/i.test(text))return make('transfer');
  if(/^(set|create|change|update|edit)\b.*\bbudget\b/i.test(text)){
    const name=tail(text.replace(/^\w+\s+/,'').replace(/\b(budget|monthly|overall|limit|named)\b/ig,''));
    if(/^create/i.test(text))return make('plan',{name});
    return /overall|limit/i.test(text)?make('limit',{budget:name}):make('budget',{category:name});
  }
  if(/^(create|start|add)\b.*\b(savings? goal|goal)\b/i.test(text))
    return make('goal',{name:tail(text.replace(/^\w+\s+/,'').replace(/\b(savings?|goal|named|called)\b/ig,''))});
  if(/^(withdraw|add|save|contribute)\b/i.test(text) && /savings|goal|^(withdraw|save|contribute)\b/i.test(text))
    return make(/^withdraw/i.test(text)?'withdraw':'contribute',{name:tail(text.replace(/^\w+\s+/,'').replace(/\b(from|savings?|goal)\b/ig,''))});
  if(/^(i )?(received|paid)\b.*interest/i.test(text)&&!/\b(lent|borrowed|from|to)\b/i.test(text))return;
  if(/^(i )?(?:paid|received)\b.*\b(?:to|from)\b/i.test(text)&&!/\b(?:card|emi|interest|salary|paid back)\b/i.test(text))return;
  const returned=text.match(/^(.+?) (?:returned|repaid|paid back)\s+/i);
  if(returned && !/^i$/i.test(returned[1]))return make('collect',{name:returned[1],mixed:/\bincluding interest\b/i.test(text)});
  if(/^(i )?(borrowed|borrow|lent|lend|repay|repaid|paid back|collected|collect)\b/i.test(text) ||
     /^(i )?(received|paid)\b.*interest/i.test(text)){
    const kind=/^(i )?borrow/i.test(text)?'borrow':/\b(lend|lent)\b/i.test(text)&&!/interest/i.test(text)?'lend':
      /collec|received/i.test(text)?'collect':'repay';
    const mixed=/\b(?:including|includes?|with|plus|and|incl\.?|inclusive of)\s+(?:the )?interest\b/i.test(text);
    const name=text.replace(/\s+(?:including|includes?|with|plus|incl\.?|inclusive of)\s+(?:the )?interest\b/i,'').match(/\b(?:from|to) (.+)$/i)?.[1]??text.match(/^(?:i )?(?:lent|repaid|paid back) ([a-z ]+?)\s*(?:₹|\d)/i)?.[1];
    return make(kind,{name:/lent money/i.test(name??'')?undefined:name,mixed,interest:!mixed&&/\binterest\b/i.test(text)&&(/\binterest only\b|\bonly interest\b|^(i )?(paid|received)\b.*\binterest (from|to)\b/i.test(text))?value:undefined});
  }
  if(/^(i )?(pay|paid|record)\b.*\bemi\b/i.test(text))
    return make('emi',{name:tail(text.replace(/^(i )?\w+\s+/i,'').replace(/\bemi\b/i,''))});
  const intent=cardIntent(text);
  if(intent==='ambiguous')return;
  if(intent==='purchase'){
    const desc=tail(text.replace(/^(?:i )?(?:paid|spent|bought|made|record|purchased|charged|add)\b/i,'')
      .replace(/\b(?:using|with|via|credit|card|purchase)\b/ig,''));
    return make('expense',{creditPurchase:true,description:desc||undefined,category:desc||undefined});
  }
  if(intent)return make(intent,{account:account?.[1]});
  if(/\b(loan|card|lent|borrow|borrowed|repayment|interest|emi|transfer|refund|settlement|returned|tomorrow|debt)\b/i.test(text))return;
  const base=account?text.slice(0,account.index):text;
  const income=/^(i )?(received|earned)\b|^add\b.*\b(salary|income|received)\b/i.test(base);
  if(/\b(?:back|principal|collection|reimbursed|advance|repaid|repay|savings?|deposit|settled|payment|cashback)\b/i.test(base))return;
  if(/\b(?:expense|spent)\b/i.test(base)&&income)return;
  if(!income && !/^(i )?(spent|paid|expense)\b|^add\b.*\b(expense|another)\b|^(?:₹\s*)?\d[\d,.]* for /i.test(base))return;
  const merchant=base.match(/\s+at (.+)$/i);
  const desc=tail((merchant?base.slice(0,merchant.index):base).replace(/^(?:i )?(spent|paid|expense|add|received|earned)\b/i,''));
  return make(income?'income':'expense',{description:merchant?.[1]||desc||undefined,
    category:desc||(/another/i.test(base)?previousCategory:undefined),account:account?.[1]});
}

export function patch(text:string,day:string):Partial<Draft>|undefined {
  const s=relativeDates(normalize(text),day).replace(/^actually[, ]+/i,'').replace(/^(make|change) the previous one/i,'$1 it');
  const correction=s.match(/^(?:(?:make|change|set) (?:the )?amount(?: to)?|(?:it was|that was))\s+(.+)$/i);
  if(correction&&amount(correction[1]))return {amount:correction[1]};
  if(/^actually[ ,]+/i.test(text)&&amount(s))return {amount:s};
  const key=fields.find(f=>s.toLowerCase().startsWith(f+':'));
  if(key){
    const value=text.slice(key.length+1).trim();
    return {[key]:key==='date'&&/^(today|yesterday)$/i.test(value)?dayOf(value,day):value};
  }
  const use=s.match(/^(?:(?:actually )?make (?:it|that) (.+?) and )?use (?:my )?(.+?)(?: account)?(?: instead)?$/i);
  if(use&&!/^use (category|merchant|description|method|note) /i.test(s))return {account:use[2],...(use[1]?{amount:use[1]}:{})};
  const value=s.match(/^(?:actually[ ,]+)?(?:make (?:that|it)|change (?:that|it) to) (.+)$/i);
  if(value)return {amount:interpret(value[1],day).text||value[1]};
  const field=s.match(/^(?:use|change|set) (category|merchant|description|method|note)(?: to)? (.+)$/i);
  if(field)return {[field[1].toLowerCase()==='merchant'?'description':field[1].toLowerCase()]:field[2]};
  if(/^(?:no,? )?(?:it was )?(yesterday|today|\d{4}-\d\d-\d\d)$/i.test(s))return {date:dayOf(s,day)};
}
