/** Amounts are stored in minor units (pesewas, cents). */
export function formatMoney(minor: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-GH', { style: 'currency', currency }).format(minor / 100);
  } catch {
    return `${currency} ${(minor / 100).toFixed(2)}`;
  }
}

/** "150" or "150.50" -> 15000 / 15050. Returns null when it is not a valid amount. */
export function toMinor(input: string): number | null {
  const clean = input.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const minor = Math.round(Number(clean) * 100);
  return minor > 0 ? minor : null;
}
