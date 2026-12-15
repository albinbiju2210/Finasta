/** Convert rupee input to integer paise without silently exceeding precision. */
export function parseRupeesToPaise(value: string): number | null {
  const rupees = Number(value);

  if (!Number.isFinite(rupees)) {
    return null;
  }

  const paise = Math.round(rupees * 100);
  return Number.isSafeInteger(paise) ? paise : null;
}
