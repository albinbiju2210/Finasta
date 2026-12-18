import type { Registry, Results } from './registry';
import { type Period, previous, validatePeriod } from './period';

export const questions = {
  summary:'How is my cash flow?',
  spending:'Is my spending unusual?',
  accounts:'Show account balances',
  cards:'What do I owe on cards?',
  budgets:'How are my budgets?',
  savings:'Show savings progress',
  loans:'Show my loan summary',
  upcoming:'What is due soon?',
  personal:'Show debts and receivables',
} as const;
export type Intent = keyof typeof questions;
export function recognize(input:string):Intent | undefined {
  const text=input.toLowerCase().trim().replace(/[?.!]+$/,'');
  for(const [intent,question] of Object.entries(questions))
    if(question.toLowerCase().replace(/\?$/,'')===text) return intent as Intent;
  const phrases:Record<Intent,string[]> = {
    summary:['income','summary','cash flow','how much did i earn','income vs expenses'],
    spending:['expenses','spending','how much did i spend','top categories'],
    accounts:['accounts','balance','balances','account balances','what is my balance'],
    cards:['cards','credit cards','credit card balance'], budgets:['budget','budgets','budget status'],
    savings:['savings','goals','savings goals'], loans:['loans','loan','emi','emis'],
    upcoming:['upcoming','commitments','upcoming emis','upcoming commitments'],
    personal:['debts','receivables'],
  };
  return (Object.keys(phrases) as Intent[]).find(k=>phrases[k].includes(text));
}

export type Context = {day:string; period:Period; intent:Intent; prior?:Results['flow']} & Partial<Results>;
export async function context(tools:Registry, intent:Intent, input:Period, day:string):Promise<Context> {
  const period=validatePeriod(input,day);
  const data:Context={intent,period,day};
  switch(intent) {
    case 'summary':
    case 'spending':
      data.flow=await tools.read('flow',period);
      if(data.flow.recorded && previous(period).from>='0101-01-01')
        data.prior=await tools.read('flow',previous(period));
      if(intent==='summary'){
        data.budgets=await tools.read('budgets',period);
        data.upcoming=await tools.read('upcoming',period);
      }
      break;
    case 'accounts':
    case 'cards': data.accounts=await tools.read('accounts',period); break;
    case 'personal': data.personal=await tools.read('personal',period); break;
    case 'savings': data.savings=await tools.read('savings',period); break;
    case 'loans': data.loans=await tools.read('loans',period); break;
    case 'budgets': data.budgets=await tools.read('budgets',period); break;
    case 'upcoming': data.upcoming=await tools.read('upcoming',period); break;
    default: throw Error('Unknown intent');
  }
  return data;
}
