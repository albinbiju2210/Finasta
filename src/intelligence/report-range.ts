import { relativeDates } from './language';
import { shift, windowFor, validatePeriod, type Period, type windows } from './period';

export type Window = typeof windows[number];
export const until=(range:Period)=>shift(range.to,1);
export function priorMonth(range:Period){
  return windowFor(range.from,'Last month');
}

// Users name inclusive calendar days. SQLite filters use [from, until).
// Period.to stays inclusive only for compatibility with existing financial services.
export function resolveRange(input:string,day:string,selected:Window,prior?:Period){
  let text=relativeDates(input.toLowerCase().trim().replace(/[?.!]+$/,''),day);
  const pair=text.match(/\b(?:from |between )?(\d{4}-\d\d-\d\d) (?:to|through|and|–|-) (\d{4}-\d\d-\d\d)\b/);
  const single=text.match(/\b(?:last month|previous month|this month|current month|month to date|last (?:7|30) days|today|yesterday|\d{4}-\d\d-\d\d)\b/);
  let range=prior??windowFor(day,selected);
  const found=pair??single;
  if(found){
    const token=found[0];
    if(pair)range={from:pair[1],to:pair[2]};
    else if(token==='previous month')range=priorMonth(range);
    else if(token==='last month')range=windowFor(day,'Last month');
    else if(token.startsWith('last '))range={from:shift(day,token==='last 7 days'?-6:-29),to:day};
    else if(token.includes('month'))range=windowFor(day,'Month to date');
    else{
      const date=token==='today'?day:token==='yesterday'?shift(day,-1):token;
      range={from:date,to:date};
    }
    text=text.replace(token,' ').replace(/'s\b/g,'').replace(/\s+/g,' ').trim().replace(/ (during|on|in|for)$/,'');
  }
  if(text!=='month over month'&&/\b(?:yesterday|today|tomorrow|last (?!five\b)|previous month|next |this month|current month|ago|week|months?|year|\d{4}-\d\d-\d\d)\b/.test(text))
    throw Error('Unsupported or conflicting range');
  return {text,range:validatePeriod(range,day),explicit:!!found};
}
