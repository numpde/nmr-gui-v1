import {
  analysisResultRef,
  executionAttemptRef,
  principalRef,
  projectRef,
  providerRef
} from "../helpers/public-api-refs";
import { describe, expect, it } from "vitest";

import {
  JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-analysis-result-list";
import {
  JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-analysis-result-read";
import type { AnalysisResultListItem } from "../../../src/api/job-analysis-result-list";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireSha256Fingerprint } from "../../../src/api/sha256-fingerprint";
import {
  admitAnalysisResultRead,
  analysisResultPageTarget,
  analysisResultListUpdateFromResult,
  analysisResultReadStateFromResult,
  analysisResultReadRetryTarget,
  analysisResultReadTarget,
  type AnalysisResultListState
} from "../../../src/features/workspace/analysis-result-state";
import { admitReadTarget } from "../../../src/features/workspace/page-target";
import {
  admittedJobRequestScope,
  jobRequestScope,
  sameJobRequestScope,
  type JobSelectionTarget
} from "../../../src/features/workspace/job-request-scope";
import type { ProjectRequestScope } from "../../../src/features/workspace/project-request-scope";
import { testAnalysisResultListCursor } from "../helpers/list-cursor-token";
import { testResultSchemaId } from "../helpers/result-schema-id";
import { testCanonicalBase64 } from "../helpers/canonical-base64";

const PROJECT_SCOPE = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 3,
  principalRef: principalRef("principal:owner"),
  projectRef: projectRef("project:alpha")
} satisfies ProjectRequestScope;
const JOB_REF = requireJobRef("test Job", "job:one");
const JOB_SCOPE = jobRequestScope(PROJECT_SCOPE, JOB_REF);
const CURSOR = testAnalysisResultListCursor("page_two");
const ATTEMPT_REF = executionAttemptRef(
  `execution_attempt:sha256:${"c".repeat(64)}`
);
const ITEM = {
  analysisResultRef: analysisResultRef(`analysis_result:sha256:${"a".repeat(64)}`
  ),
  executionAttemptRef: ATTEMPT_REF,
  providerRef: providerRef("provider:one"),
  resultSchemaId: testResultSchemaId("nmr.result.v1"),
  resultFingerprint: requireSha256Fingerprint(
    "test result fingerprint",
    `sha256:${"b".repeat(64)}`
  ),
  resultByteLength: 7,
  createdAt: "2026-07-16T00:00:00Z"
} satisfies AnalysisResultListItem;

function state(): Extract<AnalysisResultListState, { status: "success" }> {
  return {
    status: "success",
    ...JOB_SCOPE,
    results: [ITEM],
    cursorHistory: [],
    nextCursor: CURSOR
  };
}

describe("AnalysisResult Job authority", () => {
  it("derives Job scope only from the current scoped Job selection", () => {
    const selection = {
      scope: PROJECT_SCOPE,
      selection: JOB_REF
    } satisfies JobSelectionTarget;

    expect(admittedJobRequestScope(PROJECT_SCOPE, selection)).toEqual(JOB_SCOPE);
    expect(admittedJobRequestScope({
      ...PROJECT_SCOPE,
      credentialRevision: 4
    }, selection)).toBeUndefined();
    expect(sameJobRequestScope(JOB_SCOPE, {
      ...JOB_SCOPE,
      jobRef: requireJobRef("other Job", "job:other")
    })).toBe(false);
  });

  it("issues and live-admits only the published scoped continuation", () => {
    const target = analysisResultPageTarget(state())!;
    expect(target).toEqual({
      kind: "continuation",
      scope: JOB_SCOPE,
      cursor: CURSOR,
      consumedCursors: []
    });
    expect(admitReadTarget(
      target,
      JOB_SCOPE,
      target,
      false,
      sameJobRequestScope
    )).toEqual(target);
    expect(admitReadTarget(target, {
      ...JOB_SCOPE,
      credentialRevision: 4
    }, target, false, sameJobRequestScope)).toBeUndefined();
    expect(admitReadTarget(target, JOB_SCOPE, {
      ...target,
      cursor: testAnalysisResultListCursor("page_one")
    }, false, sameJobRequestScope)).toBeUndefined();
  });

  it("reissues canonical retained metadata under exact live Job scope", () => {
    const target = analysisResultReadTarget(state(), { ...ITEM })!;
    expect(target).toEqual({ scope: JOB_SCOPE, item: ITEM });
    expect(admitAnalysisResultRead(
      state(),
      JOB_SCOPE,
      { status: "idle" },
      target
    )).toEqual(target);
    expect(admitAnalysisResultRead(state(), {
      ...JOB_SCOPE,
      projectRef: projectRef("project:other")
    }, { status: "idle" }, target)).toBeUndefined();
    expect(admitAnalysisResultRead(state(), JOB_SCOPE, { status: "idle" }, {
      scope: JOB_SCOPE,
      item: {
        ...ITEM,
        resultFingerprint: requireSha256Fingerprint(
          "different fingerprint",
          `sha256:${"c".repeat(64)}`
        )
      }
    })).toBeUndefined();
    expect(admitAnalysisResultRead(state(), JOB_SCOPE, { status: "idle" }, {
      scope: JOB_SCOPE,
      item: {
        ...ITEM,
        executionAttemptRef: executionAttemptRef(
          `execution_attempt:sha256:${"d".repeat(64)}`
        )
      }
    })).toBeUndefined();
    expect(admitAnalysisResultRead(state(), JOB_SCOPE, {
      status: "running",
      ...JOB_SCOPE,
      analysisResultRef: ITEM.analysisResultRef
    }, target)).toBeUndefined();
    expect(analysisResultReadRetryTarget(state(), {
      status: "error",
      ...JOB_SCOPE,
      item: ITEM,
      message: "Read failed."
    })).toEqual(target);
  });

  it("does not issue reads from replacement-refresh evidence", () => {
    const running = {
      status: "running",
      ...JOB_SCOPE,
      results: [ITEM],
      cursorHistory: []
    } satisfies AnalysisResultListState;

    expect(analysisResultReadTarget(running, ITEM)).toBeUndefined();
    expect(analysisResultPageTarget(running)).toBeUndefined();
  });

  it("rejects conflicting retained result metadata", () => {
    const update = analysisResultListUpdateFromResult({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
        jobRef: JOB_REF,
        results: [{
          ...ITEM,
          executionAttemptRef: executionAttemptRef(
            `execution_attempt:sha256:${"d".repeat(64)}`
          )
        }],
        nextCursor: null
      }
    }, JOB_SCOPE, [ITEM], [], CURSOR);
    expect(update.state.status).toBe("error");
    expect(update.rejection?.cause).toBe("aggregation-conflict");
    expect(analysisResultReadTarget(update.state, ITEM)).toBeUndefined();
  });

  it("rejects a success correlated to another Job", () => {
    const update = analysisResultListUpdateFromResult({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
        jobRef: requireJobRef("other Job", "job:other"),
        results: [],
        nextCursor: null
      }
    }, JOB_SCOPE, [ITEM], [], CURSOR);

    expect(update.state).toMatchObject({
      status: "error",
      results: [ITEM],
      retryCursor: CURSOR
    });
    expect(update.rejection?.cause).toBe("malformed-response");
  });

  it("rejects a cursor cycle without replacing retained results", () => {
    const first = testAnalysisResultListCursor("page_one");
    const second = testAnalysisResultListCursor("page_two");
    const update = analysisResultListUpdateFromResult({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
        jobRef: JOB_REF,
        results: [],
        nextCursor: first
      }
    }, JOB_SCOPE, [ITEM], [first], second);
    expect(update.state).toMatchObject({
      status: "error",
      cause: "malformed-response",
      results: [ITEM],
      cursorHistory: [first],
      retryCursor: second
    });
  });

  it.each([
    {
      name: "execution attempt",
      provenance: {
        executionAttemptRef: executionAttemptRef(
          `execution_attempt:sha256:${"d".repeat(64)}`
        )
      }
    },
    {
      name: "provider",
      provenance: { providerRef: providerRef("provider:other") }
    }
  ])("rejects read success with a different $name", ({ provenance }) => {
    const update = analysisResultReadStateFromResult({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID,
        jobRef: JOB_REF,
        analysisResultRef: ITEM.analysisResultRef,
        executionAttemptRef: ITEM.executionAttemptRef,
        providerRef: ITEM.providerRef,
        resultSchemaId: ITEM.resultSchemaId,
        resultFingerprint: ITEM.resultFingerprint,
        resultByteLength: ITEM.resultByteLength,
        createdAt: ITEM.createdAt,
        canonicalResultBase64: testCanonicalBase64("eA=="),
        ...provenance
      }
    }, JOB_SCOPE, ITEM);

    expect(update.state).toMatchObject({
      status: "error",
      item: ITEM
    });
    expect(update.rejection?.cause).toBe("malformed-response");
  });
});
