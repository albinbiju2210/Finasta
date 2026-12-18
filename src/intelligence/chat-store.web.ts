const key='finasta-local-chat-v1';
export function readHistory(){return localStorage.getItem(key);}
export function storeHistory(value:string|null){
  if(value===null)localStorage.removeItem(key);
  else localStorage.setItem(key,value);
}
