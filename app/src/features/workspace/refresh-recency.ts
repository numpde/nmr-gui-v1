import { isPublicDateTimeString } from "../../api/public-date-time";

export type RefreshRecency = Readonly<{
  lastRefreshedAt?: string;
}>;

export type RefreshClock = () => string;

type RefreshRecencySource =
  | RefreshRecency
  | Readonly<{ status: "idle" }>;

export function currentRefreshTimestamp(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function carryRefreshRecency<State extends object>(
  state: State,
  previous: RefreshRecencySource,
  sameScope: boolean
): State & RefreshRecency {
  const lastRefreshedAt = sameScope && "lastRefreshedAt" in previous
    ? previous.lastRefreshedAt
    : undefined;
  return lastRefreshedAt === undefined
    ? state
    : Object.freeze({ ...state, lastRefreshedAt });
}

export function settleRefreshRecency<State extends object>(
  state: State,
  attempt: RefreshRecency,
  successfulFullRefresh: boolean,
  now: RefreshClock
): State & RefreshRecency {
  const refreshedAt = successfulFullRefresh ? now() : undefined;
  if (refreshedAt !== undefined && !isPublicDateTimeString(refreshedAt)) {
    throw new TypeError("Refresh clock must return a PublicDateTime value.");
  }
  const lastRefreshedAt = refreshedAt ?? attempt.lastRefreshedAt;
  return lastRefreshedAt === undefined
    ? state
    : Object.freeze({ ...state, lastRefreshedAt });
}
