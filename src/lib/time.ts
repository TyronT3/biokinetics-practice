// All times are stored as local wall-clock strings in the practice's time zone:
//   date      "YYYY-MM-DD"
//   date-time "YYYY-MM-DDTHH:MM"
// These sort and compare correctly as plain strings. Arithmetic is done by
// treating them as UTC, so the server's own time zone never matters.

export const PRACTICE_TZ = "Africa/Johannesburg"; // keep in step with practice_now() in the SQL

const pad = (n: number) => String(n).padStart(2, "0");

function asUtc(dt: string): Date {
  const s = dt.slice(0, 16); // accepts "YYYY-MM-DD", "YYYY-MM-DDTHH:MM" and Postgres "YYYY-MM-DDTHH:MM:SS"
  return new Date(s.length === 10 ? `${s}T00:00:00Z` : `${s}:00Z`);
}

function toDateTime(d: Date): string {
  return `${toDate(d)}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

function toDate(d: Date): string {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** Current wall-clock time at the practice, "YYYY-MM-DDTHH:MM". */
export function nowLocal(): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: PRACTICE_TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date())
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

export function todayLocal(): string {
  return nowLocal().slice(0, 10);
}

export function addMinutes(dt: string, minutes: number): string {
  return toDateTime(new Date(asUtc(dt).getTime() + minutes * 60_000));
}

export function addDays(date: string, days: number): string {
  return toDate(new Date(asUtc(date.slice(0, 10)).getTime() + days * 86_400_000));
}

/** 0 = Sunday … 6 = Saturday */
export function weekday(date: string): number {
  return asUtc(date.slice(0, 10)).getUTCDay();
}

/** Monday of the week containing date. */
export function startOfWeek(date: string): string {
  return addDays(date, -((weekday(date) + 6) % 7));
}

export function minutesBetween(a: string, b: string): number {
  return Math.round((asUtc(b).getTime() - asUtc(a).getTime()) / 60_000);
}

export function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export function minutesToTime(min: number): string {
  return `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
}

export const isDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
export const isTime = (s: unknown): s is string =>
  typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

const fmt = (opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-ZA", { timeZone: "UTC", ...opts });

/** "Mon, 8 Dec 2026" */
export function formatDate(date: string): string {
  return fmt({ weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(asUtc(date.slice(0, 10)));
}

/** "Monday 8 December" */
export function formatDateLong(date: string): string {
  return fmt({ weekday: "long", day: "numeric", month: "long" }).format(asUtc(date.slice(0, 10)));
}

/** "8 Dec" */
export function formatDayMonth(date: string): string {
  return fmt({ day: "numeric", month: "short" }).format(asUtc(date.slice(0, 10)));
}

/** "Mon" */
export function formatWeekday(date: string): string {
  return fmt({ weekday: "short" }).format(asUtc(date.slice(0, 10)));
}

/** "09:30" */
export function formatTime(dt: string): string {
  return dt.slice(11, 16);
}

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
