import { describe, expect, it } from "vitest";

import {
  buildAnalysisProviderListPath,
  ANALYSIS_PROVIDER_LIST_OPERATION,
  parseAnalysisProviderListRequestUrl
} from "../../../src/api/analysis-provider-list";
import {
  buildJobProviderSelectionReadPath,
  JOB_PROVIDER_SELECTION_READ_OPERATION,
  parseJobProviderSelectionReadRequestUrl
} from "../../../src/api/job-provider-selection-read";
import type { AnalysisProviderListCursorToken } from "../../../src/api/list-cursor-token";
import type { AnalysisKindRef } from "../../../src/api/analysis-kind-ref";
import type { JobRef } from "../../../src/api/job-ref";
import type { ProjectRef } from "../../../src/api/project-ref";

const PROJECT_REF = "project:alpha" as ProjectRef;
const ANALYSIS_KIND_REF = "nmr" as AnalysisKindRef;
const JOB_REF = "job:one" as JobRef;

describe("provider read contracts", () => {
  it("exposes the two signed read operations", () => {
    expect(ANALYSIS_PROVIDER_LIST_OPERATION).toMatchObject({
      method: "GET",
      pathTemplate: "/v1/providers",
      maxResponseBytes: 2_097_152
    });
    expect(JOB_PROVIDER_SELECTION_READ_OPERATION).toMatchObject({
      method: "GET",
      pathTemplate: "/v1/jobs/{job_ref}/providers",
      maxResponseBytes: 65_536
    });
  });

  it("builds and parses canonical provider discovery scope", () => {
    const path = buildAnalysisProviderListPath({
      projectRef: PROJECT_REF,
      analysisKindRef: ANALYSIS_KIND_REF,
      limit: 25,
      cursor: "bmV4dA" as AnalysisProviderListCursorToken
    });
    expect(path).toBe(
      "/v1/providers?project_ref=project%3Aalpha&analysis_kind_ref=nmr&limit=25&cursor=bmV4dA"
    );
    expect(parseAnalysisProviderListRequestUrl(`https://api.example.test${path}`))
      .toEqual({
        projectRef: PROJECT_REF,
        analysisKindRef: ANALYSIS_KIND_REF,
        limit: 25,
        cursor: "bmV4dA"
      });
  });

  it("builds and parses the literal Job selection route", () => {
    const path = buildJobProviderSelectionReadPath({ jobRef: JOB_REF });
    expect(path).toBe("/v1/jobs/job:one/providers");
    expect(
      parseJobProviderSelectionReadRequestUrl(`https://api.example.test${path}`)
    ).toEqual({ jobRef: JOB_REF });
  });

  it.each([
    "/v1/providers?analysis_kind_ref=nmr&project_ref=project%3Aalpha",
    "/v1/providers?analysis_kind_ref=nmr",
    "/v1/providers?project_ref=project%3Aalpha",
    "/v1/providers?project_ref=project%3Aalpha&analysis_kind_ref=nmr&limit=0",
    "/v1/providers?project_ref=project%3Aalpha&analysis_kind_ref=nmr&cursor=bad%3D"
  ])("rejects a non-contract discovery URL: %s", (path) => {
    expect(() =>
      parseAnalysisProviderListRequestUrl(`https://api.example.test${path}`)
    ).toThrow();
  });

  it.each([
    "/v1/jobs/job:one/providers/",
    "/v1/jobs/job%3Aone/providers",
    "/v1/jobs/job:one/providers?extra=true"
  ])("rejects a non-contract selection URL: %s", (path) => {
    expect(() =>
      parseJobProviderSelectionReadRequestUrl(`https://api.example.test${path}`)
    ).toThrow();
  });
});
