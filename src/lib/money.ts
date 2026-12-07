/** 123456 -> "R 1 234.56" */
export function formatMoney(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(Math.round(cents));
  const rands = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${sign}R ${rands}.${String(abs % 100).padStart(2, "0")}`;
}

/** "1 234.50", "R1234,5", "650" -> cents. Returns null if not a valid amount. */
export function parseMoney(input: unknown): number | null {
  if (typeof input !== "string") return null;
  const cleaned = input.replace(/[R\s]/gi, "").replace(",", ".");
  if (!/^-?\d+(\.\d{0,2})?$/.test(cleaned)) return null;
  return Math.round(parseFloat(cleaned) * 100);
}

/** cents -> "650.00" for form inputs */
export function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2);
}
