import { File,Paths } from 'expo-file-system';
const file=()=>new File(Paths.document,'finasta-local-chat-v1.json');
export function readHistory(){const f=file();return f.exists?f.textSync():null;}
export function storeHistory(value:string|null){
  const f=file();
  if(value===null){if(f.exists)f.delete();return;}
  if(!f.exists)f.create();
  f.write(value);
}
