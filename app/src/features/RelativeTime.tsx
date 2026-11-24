import { useLayoutEffect, useState, useSyncExternalStore } from "react";

import { formatRelativeTime, formatTimestampForDisplay } from "./relative-time-format";

const CLOCK_REFRESH_MILLISECONDS = 30_000;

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
