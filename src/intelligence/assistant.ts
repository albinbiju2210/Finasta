import type { SQLiteDatabase } from 'expo-sqlite';
import { todayLocal } from '../core/personal';
import { context, recognize, type Intent } from './context';
import { insights, type Insight } from './insights';
import { windowFor, windows, type Period } from './period';
import { withRegistry } from './registry';

export type WindowName = typeof windows[number];
export interface Assistant {
  answer(question:string, window:WindowName, explicit?:Period):Promise<Insight[] | null>;
}

// No transcript, financial data, database or tool capability in this interface.
// Future remote output must be treated as an untrusted intent proposal.
export interface CloudProvider {
  readonly available:boolean;
  classify(redactedQuestion:string):Promise<unknown>;
}
export const cloud:CloudProvider=Object.freeze({
  available:false,
  async classify():Promise<never> { throw Error('Cloud AI is not connected'); },
});

export function localAssistant(db:SQLiteDatabase):Assistant {
  return {
    async answer(question, window, explicit) {
      if(typeof question!=='string' || question.length>180 || !windows.includes(window))
        throw Error('Invalid question');
      const intent:Intent|undefined=recognize(question);
      if(!intent) return null;
      const day=todayLocal();
      const range=explicit??windowFor(day,window);
      return withRegistry(db,day,async tools=>insights(await context(tools,intent,range,day)));
    },
  };
}
