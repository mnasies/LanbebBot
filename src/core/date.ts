// Date helpers: today in EAT (Africa/Addis_Ababa) and date validation.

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
