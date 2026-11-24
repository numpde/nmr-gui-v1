import { isPublicDateTimeString } from "../api/public-date-time";

const RELATIVE_TIME_FORMAT = new Intl.RelativeTimeFormat("en", {
  numeric: "always"
});

export function formatTimestampForDisplay(timestamp: string): string {
  if (!isPublicDateTimeString(timestamp)) {
    throw new TypeError("Displayed time requires a PublicDateTime value.");
  }
  return timestamp.replace(/\.[0-9]{6}Z$/, "Z");
}

export function formatRelativeTime(timestamp: string, now: number): string {
  if (!isPublicDateTimeString(timestamp)) {
    throw new TypeError("Relative time requires a PublicDateTime value.");
  }
  if (!Number.isFinite(now)) {
    throw new TypeError("Relative time clock must be finite milliseconds.");
  }

  const differenceSeconds = (Date.parse(timestamp) - now) / 1_000;
  const absoluteSeconds = Math.abs(differenceSeconds);
  if (absoluteSeconds < 60) {
    return differenceSeconds <= 0
      ? "less than a minute ago"
      : "in less than a minute";
  }

  const [unit, unitSeconds] = relativeTimeUnit(absoluteSeconds);
  const magnitude = Math.round(absoluteSeconds / unitSeconds);
  return RELATIVE_TIME_FORMAT.format(
    differenceSeconds < 0 ? -magnitude : magnitude,
    unit
  );
}

function relativeTimeUnit(
  absoluteSeconds: number
): readonly [Intl.RelativeTimeFormatUnit, number] {
  const minute = 60;
  const hour = 60 * minute;
  const day = 24 * hour;
  const week = 7 * day;
  const month = 30 * day;
  const year = 365 * day;

  if (absoluteSeconds < hour) return ["minute", minute];
  if (absoluteSeconds < day) return ["hour", hour];
  if (absoluteSeconds < week) return ["day", day];
  if (absoluteSeconds < month) return ["week", week];
  if (absoluteSeconds < year) return ["month", month];
  return ["year", year];
}
