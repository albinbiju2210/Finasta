import type { Mark } from '../core/backup-progress';
import { maximumBytes } from '../core/recovery';
export const available = true;

export async function writeCopy(text:string,name:string, mark?:Mark) {
  mark?.('download');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], {type:'application/json'}));
  link.download = name;
  setTimeout(() => URL.revokeObjectURL(link.href),30000);
  link.click();
  mark?.('download requested');
  return 'Download requested. Verify the file in Downloads · ' + name;
}
export function chooseCopy() {
  return new Promise<{name:string;text:string}|null>((resolve,reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.oncancel = () => resolve(null);
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      if (file.size > 2*maximumBytes+1024) return reject(Error('This file exceeds the backup size limit.'));
      file.text().then(text => resolve({name:file.name,text}),reject);
    };
    input.click();
  });
}
