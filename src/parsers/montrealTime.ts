const MONTREAL_TIME_ZONE = "America/Toronto";

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

const montrealClock = new Intl.DateTimeFormat("en-US", {
  timeZone: MONTREAL_TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
});

/**
 * Gets how far Montreal's clocks are from UTC at an instant, in milliseconds: -5 hours in winter,
 * -4 hours in summer.
 */
function montrealOffsetAt(utcMs: number): number {
  const parts = montrealClock.formatToParts(new Date(utcMs));
  const part = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((p) => p.type === type)?.value);
  const clockAsUtc = Date.UTC(
    part("year"),
    part("month") - 1,
    part("day"),
    part("hour"),
    part("minute")
  );
  const utcMinute = Math.floor(utcMs / 60_000) * 60_000;
  return clockAsUtc - utcMinute;
}

/**
 * Converts a time read off a Montreal clock to the instant it refers to, whether daylight saving
 * time applies or not.
 * @param month - Month from 0 (January) to 11
 */
export function fromMontrealTime(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number
): Date {
  const clockAsUtc = Date.UTC(year, month, day, hour, minute);
  // Read as UTC, the clock time is 4 or 5 hours off the real instant, so its offset is only a
  // guess. Correct it with the offset at the guessed instant: they only differ near a clock change.
  const guess = clockAsUtc - montrealOffsetAt(clockAsUtc);
  return new Date(clockAsUtc - montrealOffsetAt(guess));
}

/**
 * Does the same for the time of an update that a city writes without its year. An update can't be in the
 * future, so if the current year gives a future date, it must be from last year. The margin of one day
 * allows for differences between clocks.
 * @param month - Month from 0 (January) to 11
 */
export function fromMontrealTimeWithoutYear(
  month: number,
  day: number,
  hour: number,
  minute: number
): Date {
  const now = new Date();
  const inYear = (year: number): Date => fromMontrealTime(year, month, day, hour, minute);
  const date = inYear(now.getFullYear());
  return date.getTime() > now.getTime() + ONE_DAY_MS ? inYear(now.getFullYear() - 1) : date;
}

const MONTHS: ReadonlyMap<string, number> = new Map(
  [
    "january february march april may june july august september october november december",
    "janvier février mars avril mai juin juillet août septembre octobre novembre décembre",
  ].flatMap((names) => names.split(" ").map((name, month) => [name, month] as const))
);

/**
 * Gets a month from its English or French name, from 0 (January) to 11. Undefined if it isn't one.
 */
export function getMonth(name: string): number | undefined {
  return MONTHS.get(name.toLowerCase());
}
