import { seal, unseal } from '../core/backup-security';
import { snapshot, recover } from './history';
import type { Session } from './conversation';

type Store = {readHistory:()=>string|null;storeHistory:(value:string|null)=>void};
type Random = (length:number)=>Promise<Uint8Array>;
const prefix='FINASTA chat v1\n';
const changed='Saved chats changed. Reopen the assistant.';
export function storageKind(value:string|null){
  if(value===null)return 'off';
  if(value.length>12500000)throw Error('Invalid chat size');
  if(value.startsWith('{"header":'))return 'locked';
  // Only accept the exact display-only format produced by earlier installations.
  if(snapshot(recover(value))!==value)throw Error('Incompatible chats');
  return 'legacy';
}
export async function unlockChats(value:string,password:string){
  if(storageKind(value)!=='locked')throw Error('Encrypted chats required');
  const result=await unseal(value,password);
  if(result.legacy||!result.text.startsWith(prefix))throw Error('Invalid chat payload');
  return recover(result.text.slice(prefix.length));
}

// Recheck after asynchronous key derivation so an erase or restore wins.
export async function protectChats(store:Store,expected:string|null,state:Session,password:string,
  confirmation:string,random:Random,active:()=>boolean){
  const body=snapshot(state);
  recover(body);
  const next=await seal(prefix+body,password,confirmation,random);
  if(!active()||store.readHistory()!==expected)throw Error(changed);
  store.storeHistory(next);
  if(store.readHistory()!==next)throw Error('Chat write failed');
  return next;
}
