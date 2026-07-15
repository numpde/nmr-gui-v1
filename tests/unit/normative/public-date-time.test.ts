import { describe, expect, it } from "vitest";

import { isPublicDateTimeString } from "../../../src/api/public-date-time";

describe("PublicDateTime", () => {
  it.each([
    "2026-07-15T02:30:00Z",
    "2026-07-15T02:30:00.000001Z",
    "2024-02-29T23:59:59.999999Z",
    "2000-02-29T00:00:00Z"
  ])("accepts the API's canonical UTC rendering: %s", (value) => {
    expect(isPublicDateTimeString(value)).toBe(true);
  });

  it.each([
    "0000-01-01T00:00:00Z",
    "1900-02-29T00:00:00Z",
    "2026-02-29T00:00:00Z",
    "2026-02-30T00:00:00Z",
    "2026-07-15t02:30:00z",
    "2026-07-15T02:30:00+00:00",
    "2026-07-15T02:30:00.000000Z",
    "2026-07-15T02:30:00.001Z"
  ])("rejects a noncanonical or impossible API timestamp: %s", (value) => {
    expect(isPublicDateTimeString(value)).toBe(false);
  });
});
