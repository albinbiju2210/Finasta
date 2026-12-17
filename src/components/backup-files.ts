import { Directory, File } from 'expo-file-system';
import { Platform } from 'react-native';
import type { Mark } from '../core/backup-progress';
import { maximumBytes } from '../core/recovery';

export const available = Platform.OS === 'android';
export async function writeCopy(text:string, name:string, mark?:Mark) {
  mark?.('choose destination');
  const folder = await Directory.pickDirectoryAsync();
  if (!folder.uri.startsWith('content://com.android.externalstorage.documents/')) {
    throw Error('Choose a local folder in internal storage or on an SD card.');
  }
  mark?.('destination selected');
  mark?.('writing');
  const file = folder.createFile(name,'application/json');
  try {
    await file.write(text);
    mark?.('write complete');
    mark?.('readback');
    if (await file.text() !== text) throw Error('Could not verify the saved file. Do not use it.');
  } catch (error) {
    // Only this export's newly created document may be removed.
    try { await file.delete(); } catch { throw Error('Could not verify or remove the incomplete export. Do not use it.'); }
    throw error;
  }
  mark?.('export complete');
  return 'Backup saved and verified · ' + file.name;
}

export async function chooseCopy() {
  const choice = await File.pickFileAsync({multipleFiles:false});
  if (choice.canceled) return null;
  const file = choice.result;
  if (file.size > 2*maximumBytes+1024) throw Error('This file exceeds the backup size limit.');
  // Some Android providers expose an opaque document ID instead of a filename.
  const name = /\.json$/i.test(file.name) ? file.name : 'Selected FINASTA backup';
  return {name,text:await file.text()};
}
