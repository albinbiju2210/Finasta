// Event names and elapsed times only. No filenames, ledger data or secrets.
export type Mark = (stage:string) => void;

export function progress(report:(stage:string,elapsedMs:number)=>void, signal?:AbortSignal):Mark {
  const start=performance.now();
  return stage=>{
    if(signal?.aborted) throw Error('Backup canceled.');
    report(stage,Math.round(performance.now()-start));
  };
}
