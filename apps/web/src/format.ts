export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const fmt = (day: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', ...o }).format(new Date(`${day}T00:00:00Z`));
/** A date most of a year away could be read as this year's, so it gets its year. */
const year = (day: string) => (Math.abs(daysUntil(day)) > 300 ? ({ year: 'numeric' } as const) : {});
export const shortDay = (day: string) => fmt(day, { weekday: 'short', day: 'numeric', month: 'short', ...year(day) }).replace(/, (\d{4})$/, ' $1');
export const longDay = (day: string) => fmt(day, { weekday: 'long', day: 'numeric', month: 'long', ...year(day) });
export function duration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h && `${h} h`, m && `${m} min`].filter(Boolean).join(' ') || '0 min';
}
/** A length of time the way people say it: "about 4 months". */
export function roughly(days: number): string {
  if (days < 14) return plural(days, 'day');
  if (days < 60) return `about ${Math.round(days / 7)} weeks`;
  return `about ${Math.round(days / 30.4)} months`;
}
export const daysUntil = (day: string) => Math.round((Date.parse(day) - Date.parse(localDay())) / 86_400_000);
export const timezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
export const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** Local calendar date, not UTC, so late evenings in India do not show tomorrow or yesterday. */
export function localDay(offset = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** When someone was last here, in the words people use. */
export function lastSeen(iso: string | null): string {
  if (!iso) return 'Never';
  const day = new Date(iso).toLocaleDateString('en-CA');
  const n = Math.round((Date.parse(localDay()) - Date.parse(day)) / 86_400_000);
  return n <= 0 ? 'Today' : n === 1 ? 'Yesterday' : n < 30 ? `${n} days ago` : shortDay(day);
}
export const rupees = (n: number) => `₹${n.toFixed(2)}`;
