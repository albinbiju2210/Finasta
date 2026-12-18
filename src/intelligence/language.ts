import { shift } from './period';

export type Input={source:'text'|'transcript';text:string};
const units='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const tens='twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const scales:Record<string,number>={crore:10000000,lakh:100000,thousand:1000,hundred:100};
const words=[...units,...tens,...Object.keys(scales)].join('|');
const sequence=new RegExp('\\b(?:'+words+')(?:[ -](?:'+words+'))*\\b','ig');
function numberWords(value:string){
  const list=value.toLowerCase().split(/[ -]/);
  let total=0,part=0,limit=100000000;
  for(const w of list){
    if(scales[w]){
      if(!part||scales[w]>=limit||part>99)return 'ambiguous-number';
      limit=scales[w];total+=part*limit;part=0;
    }else{
      const n=units.indexOf(w);
      if(part&&!(part>=20&&part%10===0&&n>0&&n<10))return 'ambiguous-number';
      if(n===0)return 'ambiguous-number';
      part+=n>0?n:(tens.indexOf(w)+2)*10;
    }
  }
  return String(total+part);
}
const weekdays='sunday monday tuesday wednesday thursday friday saturday'.split(' ');
export function relativeDates(text:string,day:string){
  return text.replace(/\blast (sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/gi,
    (_,name:string)=>shift(day,-((new Date(day+'T00:00:00Z').getUTCDay()-weekdays.indexOf(name.toLowerCase())+7)%7||7)));
}

export function interpret(text:string,day:string){
  const ambiguous=(reason:string)=>({confidence:'clarify' as const,reason,text:''});
  let s=relativeDates(text,day).replace(/^(?:please |pls )/i,'').replace(/\b(?:spendt|spetn|spentt)\b/ig,'spent');
  if(/\b(?:last month|last week|last year|ago|next week)\b/i.test(s))return ambiguous('Which exact posting date? Restate with YYYY-MM-DD.');
  if(/\b(?:or|maybe|not|never|instead|if|and|don’t|don't|didn't|minus|approx|about|around|except)\b|[?;]/i.test(s))
    return ambiguous('Please give one definite instruction with one amount.');
  const suffix=s.match(/\s+(?:using|via|into|from|at|note:)\s+.+$/i);
  if(suffix)s=s.slice(0,suffix.index);
  s=s.replace(/\b(?:petorl|petrol|gasoline)\b/ig,'fuel').replace(/\b(?:expences|expenses)\b/ig,'expense');
  s=s.replace(/\banother one\b/ig,'another')
    .replace(/(\d)\s+(lakh|crore|thousand|hundred)\b/ig,(_,digit:string,name:string)=>digit+'0'.repeat(String(scales[name.toLowerCase()]).length-1))
    .replace(sequence,numberWords)
    .replace(/(\d)\s*(?:bucks|rupees|rs\.?)\b/gi,'$1');
  if(/ambiguous-number|\d+\.\d+\s*(?:lakh|crore|thousand|hundred)|\bpoint\b/i.test(s+ ' '+text))
    return ambiguous('Please write the amount in digits, for example ₹1,250.50.');
  s=s.replace(/^(.+?) cost me (.+)$/i,'spent $2 on $1')
    .replace(/^(?:i )?filled (?:up )?fuel for (.+)$/i,'spent $1 on fuel')
    .replace(/^add (.+?) to (.+?) expense$/i,'spent $1 on $2')
    .replace(/^add another (.+?) for (.+)$/i,'spent $1 on $2')
    .replace(/^another\b/i,'add another');
  return {confidence:'candidate' as const,text:s+(suffix?.[0]??'')};
}
