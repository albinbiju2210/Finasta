import { scryptAsync } from '@noble/hashes/scrypt.js';

export function deriveBytes(secret:Uint8Array,salt:Uint8Array,params:{N:number;r:number;p:number;dkLen:number}) {
  return scryptAsync(secret,salt,params);
}
