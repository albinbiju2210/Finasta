import { empty,type Session,type Turn } from './conversation';
import { validate } from './insights';

// Persist display data only. Never recreate engine state from messages.
export function snapshot(state:Session){
  return JSON.stringify({current:state.current,threads:state.threads.map(({id,turns})=>({
    id,turns:turns.map(({asked,answered,question,message,response,pending})=>({
      asked,answered,question,message:pending?'Past preview · inactive. Check Activity for completed entries.':message,response
    }))
  }))});
}
export function recover(text:string):Session{
  const invalid=()=>{throw Error('Invalid local chat history');};
  if(text.length>2000000)invalid();
  const data:Session=JSON.parse(text);
  if(!Array.isArray(data?.threads)||data.threads.length>5||!data.threads.some(t=>t.id===data.current))invalid();
  const ids=new Set<number>();
  for(const thread of data.threads){
    if(!Number.isSafeInteger(thread.id)||thread.id<1||ids.has(thread.id)||!Array.isArray(thread.turns)||thread.turns.length>10)invalid();
    ids.add(thread.id);
    for(const t of thread.turns as Turn[]){
      if(typeof t.question!=='string'||t.question.length>512||!Number.isSafeInteger(t.asked)||!Number.isSafeInteger(t.answered)||
        (t.message!==undefined&&(typeof t.message!=='string'||t.message.length>20000)))invalid();
      if(t.response!==null)validate(t.response);
    }
  }
  return JSON.parse(snapshot(data)) as Session;
}

type Store={readHistory:()=>string|null;storeHistory:(value:string|null)=>void};
export function eraseHistory(store:Store){
  store.storeHistory(null);
  if(store.readHistory()!==null)throw Error('Could not clear retained chats.');
  return empty();
}

// Clear before replacing the ledger so a process exit cannot expose old answers.
export async function withClearedHistory<T>(store:Store,replace:()=>Promise<T>){
  eraseHistory(store);
  return replace();
}
