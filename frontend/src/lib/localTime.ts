/** Moments and the clock on the wall, in the format of a date and time field: "2026-12-30T08:00". */

/** What a clock at `timeZone` says at a moment. By default the driver's own clock. */
export function toLocalTime(moment: Date, timeZone?: string): string {
  // Swedish dates happen to be ISO dates: "2026-12-30 08:00".
  const text = moment.toLocaleString('sv-SE', {
    ...(timeZone ? { timeZone } : {}),
    dateStyle: 'short',
    timeStyle: 'short',
  });
  return text.replace(' ', 'T');
}

/** The moment at which a clock at `timeZone` says `localTime`. */
export function fromLocalTime(localTime: string, timeZone: string): Date {
  const asUtc = Date.parse(`${localTime}Z`);
  const offsetAt = (moment: number) =>
    Date.parse(`${toLocalTime(new Date(moment), timeZone)}Z`) -
    Math.floor(moment / 60_000) * 60_000;
  // The offset is that of the wrong moment at first, which matters when the clocks change.
  const guess = asUtc - offsetAt(asUtc);
  return new Date(asUtc - offsetAt(guess));
}

export function isLocalTime(text: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(text) && !Number.isNaN(Date.parse(text));
}

/** The next quarter hour, on the clock at `timeZone`. */
export function nextQuarterHour(timeZone?: string, now = new Date()): string {
  const quarter = 15 * 60_000;
  return toLocalTime(new Date(Math.ceil(now.getTime() / quarter) * quarter), timeZone);
}
