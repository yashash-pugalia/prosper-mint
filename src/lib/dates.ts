/** Shared date helpers. Server-side day keys are IST (YYYY-MM-DD). */
// shortcut: fixed +05:30 offset (IST has no DST), revisit only if a non-IST zone is ever needed.
export const indiaDate = (date: Date) =>
  new Date(date.getTime() + 330 * 60_000).toISOString().slice(0, 10);

export function indiaDayStart(ymd: string): Date {
  return new Date(`${ymd}T00:00:00+05:30`);
}

export function addDays(ymd: string, days: number): string {
  const date = new Date(`${ymd}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function isValidIsoDate(ymd: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
  const parsed = new Date(`${ymd}T00:00:00Z`);
  return (
    !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === ymd
  );
}

/** The one display formatter for dates/times: en-IN, always in IST (same on server and browser). */
export const formatIst = (date: Date, options: Intl.DateTimeFormatOptions) =>
  date.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", ...options });

/** "19 Dec 2026" for a Date or ISO string; '—' when empty, the raw string when unparseable. */
export const formatDate = (d: string | Date | null | undefined) => {
  if (!d) return "—";
  const parsed = d instanceof Date ? d : new Date(d);
  return Number.isNaN(parsed.getTime())
    ? String(d)
    : formatIst(parsed, { day: "numeric", month: "short", year: "numeric" });
};
