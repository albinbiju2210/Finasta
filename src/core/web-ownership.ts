// Expo's OPFS handles live in the document's SQLite worker, beyond any
// single provider mount. Keep one lease for that entire lifetime, including
// Strict Mode remounts. The browser releases it when the document goes away.
let lease: Promise<void> | undefined;

export function acquireDocumentLease(locks: LockManager | undefined): Promise<void> {
  if (!locks) return Promise.resolve(); // Original OPFS errors remain visible.
  if (!lease) {
    lease = new Promise<void>((resolve, reject) => {
      locks.request('finasta:sqlite:opfs', { mode: 'exclusive' }, () => {
        resolve();
        return new Promise<void>(() => {});
      }).catch(reject);
    });
  }
  return lease;
}
