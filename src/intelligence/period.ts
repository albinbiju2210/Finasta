import { isValidDateOnly } from '../core/emi-dates';

export type Period = { from:string; to:string };
const ms = 86400000;
export function shift(day:string, days:number) {
  return new Date(Date.parse(day+'T00:00:00Z') + days*ms).toISOString().slice(0,10);
}
export function validatePeriod(input:Period, today:string):Period {
  if (!input || Object.keys(input).length!==2) throw Error('Invalid range');
  const {from,to}=input;
  if (![from,to,today].every(s=>typeof s==='string' && isValidDateOnly(s)) ||
      from<'0101-01-01' || from>to || to>today || Date.parse(to)-Date.parse(from)>365*ms)
    throw Error('Invalid range');
  return {from,to};
}
export function previous({from,to}:Period):Period {
  return {from:shift(from,-1-(Date.parse(to)-Date.parse(from))/ms),to:shift(from,-1)};
}
export const windows = ['Month to date','Last month','Last 7 days','Last 30 days'] as const;
export function windowFor(day:string, name:typeof windows[number]):Period {
  const first=day.slice(0,8)+'01';
  const last=shift(first,-1);
  if(name==='Last month') return {from:last.slice(0,8)+'01',to:last};
  return {from:name==='Last 7 days'?shift(day,-6):name==='Last 30 days'?shift(day,-29):first,to:day};
}
