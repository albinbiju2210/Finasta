import type { Insight } from './insights';

export type Turn = {
  pending?:boolean;suggestions?:string[];question:string; message?:string; asked:number; answered:number; response:Insight[]|null;
};
type Thread = { id:number; turns:Turn[] };
export type Session = { current:number; threads:Thread[] };
export function empty(id=1):Session {
  return {current:id,threads:[{id,turns:[]}]};
}
export type Event = {type:'erase'} | {type:'new'} | {type:'delete'} | {type:'select';id:number} | {type:'answer';turn:Turn};
export function update(state:Session,event:Event):Session {
  const {threads,current}=state;
  switch(event.type){
    case 'erase':return empty();
    case 'new': {
      if(threads.length>=5) return state;
      const id=threads[0].id+1;
      return {current:id,threads:[{id,turns:[]},...threads]};
    }
    case 'select':
      return threads.some(t=>t.id===event.id)?{...state,current:event.id}:state;
    case 'delete': {
      const next=threads.filter(t=>t.id!==current);
      return next.length?{current:next[0].id,threads:next}:empty();
    }
    case 'answer':
      return {...state,threads:threads.map(t=>t.id===current?
        {...t,turns:[event.turn,...t.turns].slice(0,10)}:t)};
  }
}
