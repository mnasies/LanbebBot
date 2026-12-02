// Date helpers: today in EAT, date ranges, and evaluable end date.

const EAT_TIMEZONE = 'Africa/Addis_Ababa';

const eatDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: EAT_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * Returns today's date as YYYY-MM-DD in Africa/Addis_Ababa (EAT, UTC+3).
 */
export function todayEAT(now: Date = new Date()): string {
  return eatDateFormatter.format(now);
}

/**
 * Converts a Date or ISO-8601 timestamp string to YYYY-MM-DD in Africa/Addis_Ababa (EAT).
 */
export function dateToEAT(input: string | Date): string {
  const d = typeof input === 'string' ? new Date(input) : input;
  return eatDateFormatter.format(d);
}

/**
 * Adds a number of days to a YYYY-MM-DD date string and returns YYYY-MM-DD.
 */
export function addDays(dateStr: string, days: number): string {
  const [yearStr, monthStr, dayStr] = dateStr.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const utcDate = new Date(Date.UTC(year, month - 1, day + days));
  return utcDate.toISOString().slice(0, 10);
}

/**
 * Validates that a string is a real calendar date in YYYY-MM-DD format.
 */
export function isValidDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [yearStr, monthStr, dayStr] = value.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/**
 * Returns an inclusive array of YYYY-MM-DD date strings from startDate through endDate.
 * Returns [] if startDate > endDate.
 */
export function dateRange(startDate: string, endDate: string): string[] {
  if (!isValidDateString(startDate) || !isValidDateString(endDate)) {
    throw new Error('Invalid date string passed to dateRange.');
  }
  if (startDate > endDate) {
    return [];
  }

  const dates: string[] = [];
  let current = startDate;
  while (current <= endDate) {
    dates.push(current);
    current = addDays(current, 1);
  }
  return dates;
}

/**
 * Returns the last evaluable YYYY-MM-DD date in EAT:
 * todayEAT(now) - gracePeriodDays, capped by challengeEndDate if earlier.
 */
export function evaluableEndDate(
  gracePeriodDays: number,
  challengeEndDate?: string | null,
  now: Date = new Date()
): string {
  const cutoff = addDays(todayEAT(now), -gracePeriodDays);
  if (challengeEndDate && isValidDateString(challengeEndDate) && challengeEndDate < cutoff) {
    return challengeEndDate;
  }
  return cutoff;
}
