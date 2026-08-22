// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import { requireJobRef } from "../../../src/api/job-ref";
import {
  buildResultViewerHref,
  parseResultViewerRoute
} from "../../../src/features/result-viewer/result-viewer-route";
import { analysisResultRef } from "../helpers/public-api-refs";
import { credentialRef } from "../helpers/client-signing-credential";

const route = {
  jobRef: requireJobRef("test Job reference", "job:one"),
  analysisResultRef: analysisResultRef(
    `analysis_result:sha256:${"a".repeat(64)}`
  ),
  credentialRef: credentialRef("credential:user:test-user:initial")
};

afterEach(() => window.history.replaceState(null, "", "/"));

describe("result viewer route", () => {
  it("maps the v1b viewer URL to the nested API resource identity", () => {
    const href = buildResultViewerHref(route);
    window.history.replaceState(null, "", href);

    expect(href).toBe(
      `/v1b/jobs/job:one/analysis-results/${route.analysisResultRef}` +
      "#credential=credential:user:test-user:initial"
    );
    expect(parseResultViewerRoute(window.location)).toEqual(route);
  });

  it.each([
    ["missing credential", `/v1b/jobs/job:one/analysis-results/${route.analysisResultRef}`],
    ["extra fragment field", `${buildResultViewerHref(route)}&extra=1`],
    ["query", `${buildResultViewerHref(route).split("#")[0]}?extra=1#credential=${route.credentialRef}`],
    ["wrong resource path", `/v1b/results/${route.analysisResultRef}#credential=${route.credentialRef}`]
  ])("rejects %s", (_name, href) => {
    window.history.replaceState(null, "", href);
    expect(parseResultViewerRoute(window.location)).toBeUndefined();
  });
});
