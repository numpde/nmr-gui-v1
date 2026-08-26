import { useLayoutEffect, useState, useSyncExternalStore } from "react";

import { isPublicDateTimeString } from "../api/public-date-time";

const CLOCK_REFRESH_MILLISECONDS = 30_000;
const RELATIVE_TIME_FORMAT = new Intl.RelativeTimeFormat("en", {
  numeric: "always"
});

const clockListeners = new Set<() => void>();
type ClockSnapshot = Readonly<{ revision: number; now: number }>;
type TimestampClockSample = ClockSnapshot & Readonly<{ timestamp: string }>;

let clockSnapshot: ClockSnapshot = { revision: 0, now: Date.now() };
let clockTimer: ReturnType<typeof setInterval> | undefined;

export function RelativeTime({ timestamp }: { timestamp: string }) {
  const sharedClock = useSyncExternalStore(
    subscribeToClock,
    currentClockSnapshot,
    currentClockSnapshot
  );
  const [timestampClock, setTimestampClock] = useState<TimestampClockSample>(
    () => ({ ...sharedClock, timestamp, now: Date.now() })
  );
  useLayoutEffect(() => {
    if (timestampClock.timestamp === timestamp) return;
    setTimestampClock({ ...sharedClock, timestamp, now: Date.now() });
  }, [timestamp]);
  const now = timestampClock.timestamp === timestamp &&
      timestampClock.revision === sharedClock.revision
    ? timestampClock.now
    : sharedClock.now;
  const relative = formatRelativeTime(timestamp, now);
  const displayedTimestamp = formatTimestampForDisplay(timestamp);

  return (
    <time
      dateTime={timestamp}
      title={displayedTimestamp}
      aria-label={`${relative}; time ${displayedTimestamp}`}
    >
      {relative}
    </time>
  );
}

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

function subscribeToClock(listener: () => void): () => void {
  clockListeners.add(listener);
  if (clockListeners.size === 1) {
    document.addEventListener("visibilitychange", handleClockVisibilityChange);
    startClockTimer();
  }
  return () => {
    clockListeners.delete(listener);
    if (clockListeners.size === 0) {
      document.removeEventListener(
        "visibilitychange",
        handleClockVisibilityChange
      );
      stopClockTimer();
    }
  };
}

function currentClockSnapshot(): ClockSnapshot {
  return clockSnapshot;
}

function refreshClock(): void {
  const now = Date.now();
  clockSnapshot = { revision: clockSnapshot.revision + 1, now };
  for (const listener of clockListeners) listener();
}

function handleClockVisibilityChange(): void {
  if (document.visibilityState !== "visible") {
    stopClockTimer();
    return;
  }
  refreshClock();
  startClockTimer();
}

function startClockTimer(): void {
  if (
    document.visibilityState !== "visible" ||
    clockTimer !== undefined
  ) return;
  clockTimer = setInterval(refreshClock, CLOCK_REFRESH_MILLISECONDS);
}

function stopClockTimer(): void {
  if (clockTimer === undefined) return;
  clearInterval(clockTimer);
  clockTimer = undefined;
}
