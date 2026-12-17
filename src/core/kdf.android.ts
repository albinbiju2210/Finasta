import { requireOptionalNativeModule } from 'expo-modules-core';
import { scryptAsync } from '@noble/hashes/scrypt.js';

const native = requireOptionalNativeModule<{
  derive(secret:Uint8Array,salt:Uint8Array): Promise<Uint8Array>;
}>('FinastaKdf');

export async function deriveBytes(secret:Uint8Array,salt:Uint8Array,params:{N:number;r:number;p:number;dkLen:number}) {
  // Expo Go lacks the bundled module. Use exactly the same algorithm there.
  if (!native) return scryptAsync(secret,salt,params);
  const key = await native.derive(secret,salt);
  if (!(key instanceof Uint8Array) || key.length !== params.dkLen) throw Error('Backup key derivation failed.');
  return key;
}
