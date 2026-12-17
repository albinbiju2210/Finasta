import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { deriveBytes } from './kdf';
import type { Mark } from './backup-progress';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { maximumBytes } from './recovery';

const parameters = {N:32768,r:8,p:3,dkLen:32};
const format = {product:'FINASTA',format:2,cipher:'XChaCha20-Poly1305',kdf:'scrypt',...parameters};
const utf8 = (s:string) => new TextEncoder().encode(s);
const damaged = 'Backup password is incorrect or the encrypted file is damaged.';
export const maxFileBytes = 2*maximumBytes+1024;

function checkPassword(password:string) {
  if(Array.from(password).length<12 || password.length>256 || !password.trim())
    throw Error('Backup password must contain 12 to 256 characters.');
}

async function derive(password:string,salt:string) {
  const secret=utf8(password);
  try { return await deriveBytes(secret,hexToBytes(salt),parameters); }
  finally { secret.fill(0); }
}

export async function seal(text:string,password:string,confirmation:string,
  random:(length:number)=>Promise<Uint8Array>,mark?:Mark) {
  checkPassword(password);
  if(password!==confirmation) throw Error('Backup passwords do not match.');
  mark?.('randomness');
  const salt=bytesToHex(await random(16)),nonce=bytesToHex(await random(24));
  if(salt.length!==32 || nonce.length!==48) throw Error('Backup randomness unavailable.');
  const header={...format,salt,nonce};
  mark?.('key derivation');
  const key=await derive(password,salt);
  let plain;
  try {
    mark?.('key ready');
    mark?.('encryption');
    plain=utf8(text);
    if(plain.length>maximumBytes) throw Error('Backup exceeds the supported size.');
    const cipher=xchacha20poly1305(key,hexToBytes(nonce),utf8(JSON.stringify(header)));
    const result=JSON.stringify({header,ciphertext:bytesToHex(cipher.encrypt(plain))});
    mark?.('encryption complete');
    return result;
  } finally { key.fill(0); plain?.fill(0); }
}

export async function unseal(text:string,password:string,mark?:Mark) {
  if(text.length>maxFileBytes) throw Error('Backup exceeds the supported size.');
  let obj;
  try { obj=JSON.parse(text); } catch { throw Error('Backup file is damaged.'); }
  if(obj?.image?.format===1 && obj.image.schema===7 && Object.keys(obj).sort().join(',')==='image,sha256')
    return {text,legacy:true};
  const h=obj?.header;
  if(h?.format!==2) throw Error('Backup format is unsupported.');
  // Authenticate exactly one supported encoding. Never derive using file-supplied costs.
  if(typeof h.salt!=='string'||typeof h.nonce!=='string'||!/^[a-f0-9]{32}$/.test(h.salt)||
     !/^[a-f0-9]{48}$/.test(h.nonce)||Object.keys(obj).join(',')!=='header,ciphertext'||
     JSON.stringify(h)!==JSON.stringify({...format,salt:h.salt,nonce:h.nonce})||
     typeof obj.ciphertext!=='string'||obj.ciphertext.length>2*(maximumBytes+16)||
     obj.ciphertext.length<32||obj.ciphertext.length%2||/[^a-f0-9]/.test(obj.ciphertext))
    throw Error('Backup header or encrypted payload is damaged or unsupported.');
  if(!password || password.length>256) throw Error('Backup password required for this encrypted file.');
  mark?.('key derivation');
  const key=await derive(password,h.salt);
  try {
    mark?.('key ready');
    mark?.('decryption');
    const cipher=xchacha20poly1305(key,hexToBytes(h.nonce),utf8(JSON.stringify(h)));
    const plain=cipher.decrypt(hexToBytes(obj.ciphertext));
    try {
      const result={text:new TextDecoder().decode(plain),legacy:false};
      mark?.('decryption complete');
      return result;
    }
    finally {plain.fill(0);}
  } catch (error) {
    if(error instanceof Error && error.message==='Backup canceled.') throw error;
    throw Error(damaged);
  }
  finally {key.fill(0);}
}
