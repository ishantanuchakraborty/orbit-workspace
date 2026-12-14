import { format, parseISO } from "date-fns";

// PocketBase stores dates as "2026-07-10 00:00:00.000Z". The team is
// IST-only and all Orbit dates are date-only concepts, so we work with the
// plain "yyyy-MM-dd" part everywhere and never let timezones shift a day.

export function pbToDate(value: string): Date {
  return parseISO(value.slice(0, 10));
}

export function dateToPb(date: Date): string {
  return `${format(date, "yyyy-MM-dd")} 00:00:00.000Z`;
}

export function fmtDay(value: string | Date, pattern = "MMM d"): string {
  const d = typeof value === "string" ? pbToDate(value) : value;
  return format(d, pattern);
}

export function todayLocal(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}
