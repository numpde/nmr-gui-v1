import { describe, expect, it } from "vitest";

import {
  buildJobProviderSelectionUpdateBody,
  buildJobProviderSelectionUpdatePath,
  JOB_PROVIDER_SELECTION_UPDATE_OPERATION,
  isDefinitiveJobProviderSelectionUpdateRejectionStatus,
  parseJobProviderSelectionUpdateBody,
  parseJobProviderSelectionUpdateRequestUrl
} from "../../../src/api/job-provider-selection-update";
import {
  JOB_PROVIDER_SELECTION_MAX_ITEMS
} from "../../../src/api/job-provider-selection-response";
import { requireJobRef } from "../../../src/api/job-ref";
import type { ProviderRef } from "../../../src/api/provider-ref";

const JOB_REF = requireJobRef("test Job", "job:one");
const ALPHA = "provider:alpha" as ProviderRef;
const BETA = "provider:beta" as ProviderRef;

describe("Job-provider-selection update contract", () => {
  it("exposes one content-bearing PUT and its certainty partition", () => {
    expect(JOB_PROVIDER_SELECTION_UPDATE_OPERATION).toMatchObject({
      method: "PUT",
      pathTemplate: "/v1/jobs/{job_ref}/providers",
      maxResponseBytes: 65_536
    });
    for (const status of [400, 401, 403, 408, 413, 414, 431]) {
      expect(isDefinitiveJobProviderSelectionUpdateRejectionStatus(status))
        .toBe(true);
    }
    for (const status of [200, 500, 503]) {
      expect(isDefinitiveJobProviderSelectionUpdateRejectionStatus(status))
        .toBe(false);
    }
  });

  it("builds and parses the literal Job route", () => {
    const path = buildJobProviderSelectionUpdatePath({ jobRef: JOB_REF });
    expect(path).toBe("/v1/jobs/job:one/providers");
    expect(
      parseJobProviderSelectionUpdateRequestUrl(
        `https://api.example.test${path}`
      )
    ).toEqual({ jobRef: JOB_REF });
  });

  it.each([
    "/v1/jobs/job:one/providers/",
    "/v1/jobs/job%3Aone/providers",
    "/v1/jobs/job:one/providers?extra=true",
    "/v1/jobs/job:one/providers#fragment"
  ])("rejects a non-contract update target: %s", (path) => {
    expect(() =>
      parseJobProviderSelectionUpdateRequestUrl(
        `https://api.example.test${path}`
      )
    ).toThrow();
  });

  it("sorts one provider set without mutating its caller", () => {
    const providerRefs = [BETA, ALPHA];
    const body = buildJobProviderSelectionUpdateBody({ providerRefs });
    expect(body).toBe(
      '{"provider_refs":["provider:alpha","provider:beta"]}'
    );
    expect(providerRefs).toEqual([BETA, ALPHA]);
    expect(parseJobProviderSelectionUpdateBody(body)).toEqual({
      providerRefs: [ALPHA, BETA]
    });
  });

  it("admits empty and maximum-size provider sets", () => {
    expect(buildJobProviderSelectionUpdateBody({ providerRefs: [] }))
      .toBe('{"provider_refs":[]}');
    const providerRefs = Array.from(
      { length: JOB_PROVIDER_SELECTION_MAX_ITEMS },
      (_, index) => `provider:p${index}` as ProviderRef
    );
    expect(() => buildJobProviderSelectionUpdateBody({ providerRefs }))
      .not.toThrow();
  });

  it.each([
    ["invalid ref", ["alpha"]],
    ["duplicate ref", [ALPHA, ALPHA]],
    [
      "too many refs",
      Array.from(
        { length: JOB_PROVIDER_SELECTION_MAX_ITEMS + 1 },
        (_, index) => `provider:p${index}`
      )
    ]
  ])("rejects an invalid provider set: %s", (_name, providerRefs) => {
    expect(() => buildJobProviderSelectionUpdateBody({
      providerRefs: providerRefs as ProviderRef[]
    })).toThrow();
  });

  it.each([
    ["invalid JSON", "not-json"],
    ["missing key", "{}"],
    ["extra key", '{"provider_refs":[],"extra":true}'],
    ["duplicate member", '{"provider_refs":[],"provider_refs":[]}'],
    ["invalid ref", '{"provider_refs":["alpha"]}'],
    ["duplicate ref", '{"provider_refs":["provider:a","provider:a"]}'],
    [
      "unsorted refs",
      '{"provider_refs":["provider:beta","provider:alpha"]}'
    ]
  ])("rejects a non-canonical signed body: %s", (_name, body) => {
    expect(() => parseJobProviderSelectionUpdateBody(body)).toThrow();
  });

  it("rejects a signed body beyond the contract byte budget", () => {
    expect(() => parseJobProviderSelectionUpdateBody(" ".repeat(65_537)))
      .toThrow("exceeds its contract budget");
  });
});
