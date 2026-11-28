/** Romanian counting: "1 zi", "3 zile", "20 de zile", "101 zile". */
export function countRo(n: number, one: string, many: string) {
  const abs = Math.abs(n);
  if (abs === 1) return `${n} ${one}`;
  return abs !== 0 && (abs % 100 === 0 || abs % 100 >= 20) ? `${n} de ${many}` : `${n} ${many}`;
}

export const stamps = (n: number) => countRo(n, "ștampilă", "ștampile");
