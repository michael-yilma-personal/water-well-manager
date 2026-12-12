/** The device's local calendar day as YYYY-MM-DD (not the UTC day). */
export function localDateKey(d: Date | string | number): string {
  const t = new Date(d);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
}
