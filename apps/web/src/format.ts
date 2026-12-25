export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const fmt = (day: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', ...o }).format(new Date(`${day}T00:00:00Z`));
export const shortDay = (day: string) => fmt(day, { weekday: 'short', day: 'numeric', month: 'short' });
export const longDay = (day: string) => fmt(day, { weekday: 'long', day: 'numeric', month: 'long' });
export function duration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h && `${h} h`, m && `${m} min`].filter(Boolean).join(' ') || '0 min';
}
export const timezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
export const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** Local calendar date, not UTC, so late evenings in India do not show tomorrow or yesterday. */
export function localDay(offset = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
