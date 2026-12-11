/** Romanian counting: "1 zi", "3 zile", "20 de zile", "101 zile". */
export function countRo(n: number, one: string, many: string) {
  const abs = Math.abs(n);
  if (abs === 1) return `${n} ${one}`;
  return abs !== 0 && (abs % 100 === 0 || abs % 100 >= 20) ? `${n} de ${many}` : `${n} ${many}`;
}

export const stamps = (n: number) => countRo(n, "ștampilă", "ștampile");

/** A ledger amount: "+2", "−1", and "0" for a correction that changed no balance. */
export const signedDelta = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");
