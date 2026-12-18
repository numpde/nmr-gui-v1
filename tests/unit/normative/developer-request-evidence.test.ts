import { signedJsonMutationFailure } from "../../../src/api/signed-json-mutation-failure";
import { projectRef } from "../helpers/public-api-refs";
import { describe, expect, it } from "vitest";
import type { ProblemResponseContractIssue } from "../../../src/api/problem-response";

import {
  JOB_LIST_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-list";
import type { JobListResult } from "../../../src/api/job-list";
import {
  developerSnapshotFromSignedJsonMutation,
  developerSnapshotFromReadFailure,
  developerSnapshotFromReadUpdate,
  developerSnapshotFromJobCreateResult,
  developerSnapshotFromJobProviderSelectionUpdateResult,
  developerSnapshotFromResult,
  developerSnapshotHeading,
  developerSnapshotText,
  developerRequestSnapshot,
  freezeDeveloperSnapshot,
  type ReadDeveloperSnapshot
} from "../../../src/features/workspace/developer-request-evidence";
import { projectQueryRenderSecrets, paginationRenderSecrets } from "../../../src/features/workspace/developer-request-secrets";

const REQUEST: ReadDeveloperSnapshot = developerRequestSnapshot({
  owner: "job-list",
  method: "GET",
  url: "https://api.example.test/v1/jobs?project_ref=project%3Aalpha&cursor=secret-page",
  headers: {
    "Content-Type": "application/json",
    Signature: "secret-signature"
  }
});

describe("developer request evidence", () => {
  it.each(["response-too-large", "response-processing-failure"] as const)(
    "keeps the signed read failure class and redacts its cursor for %s", status => {
      const result = { status, httpStatus: 200 as const, message: "Failed at private-cursor" };
      expect(developerSnapshotFromResult(result, ["private-cursor"])).toEqual({
        outcome: { kind: "client", cause: status, responseStatus: 200, message: "Failed at [redacted]" }
      });
    }
  );

  it.each(["read", "create"])(
    "retains a disclosed affected Upload in redacted diagnostic history: %s", operation => {
      const uploadRef = `upload:sha256:${"a".repeat(64)}`;
      const response = { httpStatus: 409, problemSource: "problem-json" as const,
        problem: { status: 409, title: "Conflict", uploadRef } };
      const snapshot = (secrets: string[]) => operation === "create"
        ? developerSnapshotFromJobCreateResult({ ...response, status: "rejected" }, secrets)
        : developerSnapshotFromResult({ ...response, status: "problem" }, secrets);
      const evidence = snapshot([]);
      expect(evidence.outcome).toMatchObject({ uploadRef: "upload:sha256:[redacted]" });
      expect(developerSnapshotText({ ...REQUEST, ...evidence })).toContain("upload:sha256:[redacted]");
      const redacted = snapshot([uploadRef]);
      expect(redacted.outcome).toMatchObject({ uploadRef: "[redacted]" });
    }
  );

  it("preserves admitted mutation problem provenance and renders redacted evidence", () => {
    const failure = signedJsonMutationFailure({
      kind: "problem", httpStatus: 500, problemSource: "problem-json",
      problem: { status: 500, title: "Upload finalization failed", detail: "Inspect private-description",
        code: "upload_finalize_failed", requestId: "request:private-description" },
      contractIssues: ["cache-control"]
    }, () => false, "Upload finalization");
    const evidence = developerSnapshotFromSignedJsonMutation(failure, ["private-description"]);
    expect(evidence.outcome).toMatchObject({
      kind: "response", status: 500, certainty: "unconfirmed", problemSource: "problem-json",
      code: "upload_finalize_failed", contractIssues: ["cache-control"], requestId: "request:[redacted]"
    });
    const text = developerSnapshotText({
      ...developerRequestSnapshot({ owner: "upload-transfer", method: "POST", url: "https://api.example.test/v1/uploads", headers: {} }),
      ...evidence
    });
    expect(text).toContain("Upload finalization failed");
    expect(text).toContain("problem-json");
    expect(text).not.toContain("private-description");
  });

  it("snapshots nested evidence before publication", () => {
    const contractIssues: ProblemResponseContractIssue[] = ["content-type"];
    const snapshot = freezeDeveloperSnapshot({
      ...REQUEST,
      outcome: {
        kind: "response",
        status: 502,
        summary: "Bad gateway",
        problemSource: "fallback",
        contractIssues
      }
    });

    contractIssues.push("request-id");
    expect(snapshot.outcome).toMatchObject({
      contractIssues: ["content-type"]
    });
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.headers)).toBe(true);
    expect(Object.isFrozen(snapshot.outcome)).toBe(true);
    expect(snapshot.outcome !== undefined &&
      "contractIssues" in snapshot.outcome &&
      Object.isFrozen(snapshot.outcome.contractIssues)).toBe(true);
  });

  it("classifies and redacts API Problem evidence", () => {
    expect(developerSnapshotFromResult({
      status: "authentication-failure",
      httpStatus: 401,
      problem: {
        status: 401,
        title: "Denied project:alpha",
        requestId: "request:project:alpha",
        code: "authorization_denied"
      },
      problemSource: "problem-json"
    }, ["project:alpha"])).toEqual({
      outcome: {
        kind: "response",
        status: 401,
        summary: "Denied [redacted]",
        requestId: "request:[redacted]",
        code: "authorization_denied",
        problemSource: "problem-json"
      }
    });
  });

  it("retains only contract-owned Job-create Problem metadata", () => {
    expect(developerSnapshotFromJobCreateResult({
      status: "rejected",
      httpStatus: 400,
      problem: {
        status: 400,
        title: "Bad request",
        detail: "Could not parse secret-peak-list",
        requestId: "request:one",
        code: "job_create_request_invalid"
      },
      problemSource: "problem-json"
    }, ["secret-peak-list"])).toEqual({
      outcome: {
        kind: "response",
        status: 400,
        summary: "Bad request",
        requestId: "request:one",
        code: "job_create_request_invalid",
        problemSource: "problem-json"
      }
    });

    expect(developerSnapshotFromJobCreateResult({
      status: "unconfirmed",
      cause: "unconfirmed-response",
      httpStatus: 502,
      message: "Acceptance is unconfirmed.",
      problem: {
        status: 502,
        title: "Upstream echoed secret-peak-list"
      },
      problemSource: "informative-problem-json"
    }, ["secret-peak-list"])).toEqual({
      outcome: {
        kind: "response",
        status: 502,
        summary: "HTTP 502",
        problemSource: "informative-problem-json"
      }
    });
  });

  it("derives retained Job-create failure text from finite causes", () => {
    expect(developerSnapshotFromJobCreateResult({
      status: "unconfirmed",
      cause: "network-error",
      message: "Network failure echoed secret-peak-list"
    }, ["secret-peak-list"])).toEqual({
      outcome: {
        kind: "transport",
        cause: "network-error",
        message: "The Job-create network request failed."
      }
    });

    expect(developerSnapshotFromJobCreateResult({
      status: "unconfirmed",
      cause: "response-processing-failure",
      httpStatus: 201,
      message: "Processing failure echoed secret-peak-list"
    }, ["secret-peak-list"])).toEqual({
      outcome: {
        kind: "client",
        cause: "response-processing-failure",
        responseStatus: 201,
        message: "The Job-create response could not be processed."
      }
    });
  });

  it("makes client-side aggregation rejection distinct from the API response", () => {
    const result: JobListResult = {
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_LIST_RESPONSE_SCHEMA_ID,
        projectRef: projectRef("project:alpha"),
        jobs: [],
        nextCursor: null
      }
    };
    expect(developerSnapshotFromReadUpdate(result, null, [])).toEqual({
      outcome: { kind: "response", status: 200 }
    });
    expect(developerSnapshotFromReadUpdate(
      result,
      {
        cause: "aggregation-conflict",
        responseStatus: 200,
        message: "Conflicting project:alpha page"
      },
      ["project:alpha"]
    )).toEqual({
      outcome: {
        kind: "client",
        cause: "aggregation-conflict",
        responseStatus: 200,
        message: "Conflicting [redacted] page"
      }
    });
    expect(() => developerSnapshotFromReadUpdate(
      { status: "network-error", message: "Network failed." },
      {
        cause: "aggregation-conflict",
        responseStatus: 200,
        message: "Impossible correlation"
      },
      []
    )).toThrow(
      "Developer read rejection requires a successful API response."
    );
  });

  it("distinguishes port failure from response-processing failure", () => {
    expect(developerSnapshotFromReadFailure({
      snapshot: REQUEST,
      phase: "port"
    }).outcome).toEqual({
      kind: "client",
      cause: "port-failure",
      message: "The job-list port failed after signed request handoff."
    });
    expect(developerSnapshotFromReadFailure({
      snapshot: REQUEST,
      phase: "response-processing"
    }).outcome).toEqual({
      kind: "client",
      cause: "response-processing-failure",
      message: "The job-list response could not be processed."
    });
  });

  it("distinguishes rejected and unconfirmed provider-update Problems", () => {
    const rejectedProblem = {
      httpStatus: 403 as const,
      problem: {
        status: 403,
        title: "Forbidden for provider:secret"
      },
      problemSource: "problem-json" as const
    };
    expect(developerSnapshotFromJobProviderSelectionUpdateResult({
      status: "rejected",
      ...rejectedProblem
    }, ["provider:secret"]).outcome).toMatchObject({
      kind: "response",
      status: 403,
      summary: "Forbidden for [redacted]"
    });
    const unconfirmedProblem = {
      httpStatus: 503 as const,
      problem: {
        status: 503,
        title: "Service unavailable for provider:secret"
      },
      problemSource: "problem-json" as const
    };
    const unconfirmed = developerSnapshotFromJobProviderSelectionUpdateResult({
      status: "unconfirmed",
      cause: "problem",
      message: "Unconfirmed for provider:secret. Read current selection.",
      ...unconfirmedProblem
    }, ["provider:secret"]);
    expect(unconfirmed.outcome).toMatchObject({
      kind: "response",
      status: 503,
      certainty: "unconfirmed",
      message: "Unconfirmed for [redacted]. Read current selection."
    });
    expect(developerSnapshotHeading({ ...REQUEST, ...unconfirmed }))
      .toBe("GET · job-list · HTTP 503 · unconfirmed");
  });

  it("renders only redacted request evidence and a truthful heading", () => {
    const snapshot: ReadDeveloperSnapshot = {
      ...developerRequestSnapshot({
        owner: "job-list",
        method: "GET",
        url: "https://api.example.test/v1/jobs?project_ref=project%3Aalpha&cursor=secret-page",
        headers: {
          "Content-Type": "application/json",
          "X-Request-Scope": "project:alpha",
          Signature: "secret-signature"
        },
        secrets: ["project:alpha"]
      }),
      outcome: { kind: "response", status: 200 }
    };
    expect(projectQueryRenderSecrets("project:alpha")).toEqual([
      "project:alpha",
      "project%3Aalpha"
    ]);
    expect(paginationRenderSecrets(["scope"], "secret-page")).toEqual([
      "scope",
      "secret-page"
    ]);
    expect(developerSnapshotHeading(snapshot)).toBe(
      "GET · job-list · HTTP 200"
    );
    expect(snapshot.headers).toEqual({
      "Content-Type": "application/json",
      "X-Request-Scope": "[redacted]",
      Signature: "[redacted]"
    });
    expect(developerSnapshotText(snapshot)).toContain(
      "cursor=%5Bredacted%5D"
    );
    expect(developerSnapshotText(snapshot)).not.toContain("secret-page");
  });
});
