import { format, startOfWeek } from "date-fns";

/**
 * Shared ISO day-key helpers.
 *
 * Check-ins, schedules and streak/freeze state all speak the same local
 * `YYYY-MM-DD` key, so the conversion logic lives in one place. Keys are
 * lexicographically comparable, which is why plain string comparisons are used
 * throughout the streak and XP engines.
 */

/** Monday-based week start used for all weekly computations. */
export const WEEK_STARTS_ON = 1;

/** Converts a Date to its ISO day key (YYYY-MM-DD). */
export function toKey(date: Date): string {
  return format(date, "yyyy-MM-dd");
}

/** Parses an ISO day key back into a local Date (midnight). */
export function fromKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** Monday-based week-start key for a date. */
export function weekKeyOf(date: Date): string {
  return format(startOfWeek(date, { weekStartsOn: WEEK_STARTS_ON }), "yyyy-MM-dd");
}