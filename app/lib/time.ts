// Store-timezone helpers for time conditions.

/** Offset of `timeZone` from UTC at the instant `utcMs`, in milliseconds. */
function offsetMs(utcMs: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(utcMs));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second")) - utcMs;
}

/** "2026-12-01T09:00" as wall-clock time in `timeZone` -> Unix seconds (null if malformed). */
export function localToEpoch(local: string, timeZone: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) return null;
  const naive = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  // Guess with the offset at the naive instant, then correct once for DST changes in between.
  let utc = naive - offsetMs(naive, timeZone);
  utc = naive - offsetMs(utc, timeZone);
  return Math.floor(utc / 1000);
}

/** Store-time clock for evaluating time conditions on the server: epoch seconds, ISO weekday, HHMM. */
export function storeClock(timeZone: string, date = new Date()) {
  const local = new Date(date.getTime() + offsetMs(date.getTime(), timeZone));
  return {
    now: Math.floor(date.getTime() / 1000),
    weekday: ((local.getUTCDay() + 6) % 7) + 1,
    hhmm: local.getUTCHours() * 100 + local.getUTCMinutes(),
  };
}
