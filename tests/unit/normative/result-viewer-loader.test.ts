import { describe, expect, it, vi } from "vitest";

import {
  JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-analysis-result-read";
import {
  JOB_READ_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-read";
import type { JobAnalysisResultReadResult } from "../../../src/api/job-analysis-result-read";
import type { JobReadResult } from "../../../src/api/job-read";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireSha256Fingerprint } from "../../../src/api/sha256-fingerprint";
import { importClientSigningJson } from "../../../src/auth/client-signing-credential";
import { isEd25519PublicKeyFingerprint } from "../../../src/auth/ed25519-key";
import {
  prepareResultViewerReads,
  type ResultViewerPorts
} from "../../../src/features/result-viewer/result-viewer-loader";
import type { ResultViewerRoute } from "../../../src/features/result-viewer/result-viewer-route";
import { testCanonicalBase64 } from "../helpers/canonical-base64";
import {
  CLIENT_SIGNING_CREDENTIAL_ID,
  CLIENT_SIGNING_JSON
} from "../helpers/client-signing-credential";
import { jobSnapshot } from "../helpers/job-snapshot";
import {
  analysisResultRef,
  executionAttemptRef,
  providerRef
} from "../helpers/public-api-refs";
import { testJobSpecification } from "../helpers/job-specification";
import { testResultSchemaId } from "../helpers/result-schema-id";
import { signedTestGet } from "../helpers/signed-request";
import { testWorkspacePorts } from "../helpers/workspace-ports";

const API_ORIGIN = "https://api.example.test";
const route: ResultViewerRoute = {
  jobRef: requireJobRef("test Job reference", "job:one"),
  analysisResultRef: analysisResultRef(
    `analysis_result:sha256:${"a".repeat(64)}`
  ),
  credentialRef: CLIENT_SIGNING_CREDENTIAL_ID
};

describe("result viewer loading", () => {
  it("uses the exact remembered credential to read the routed result", async () => {
    const credential = await importClientSigningJson(CLIENT_SIGNING_JSON);
    const job = successfulJob();
    const response = successfulResult();
    const runJobRead = vi.fn(
      async (): Promise<JobReadResult> => job
    );
    const runJobAnalysisResultRead = vi.fn(
      async (): Promise<JobAnalysisResultReadResult> => response
    );
    const get = vi.fn<
      ResultViewerPorts["signedRequestPreparer"]["get"]
    >(async (input) => (await signedTestGet(input.url)).signedRequest);
    const ports = viewerPorts({
      credentials: [{ apiOrigin: API_ORIGIN, credential }],
      runJobRead,
      runJobAnalysisResultRead,
      get
    });
    const controller = new AbortController();

    const preparation = await prepareResultViewerReads(
      route,
      { nmrApiOrigin: API_ORIGIN },
      ports,
      controller.signal
    );
    if (preparation.status !== "ready") {
      throw new Error("Expected prepared viewer reads.");
    }
    await expect(preparation.readJob(controller.signal)).resolves.toEqual(job);
    await expect(preparation.readResult(controller.signal)).resolves.toEqual(response);
    expect(get).toHaveBeenNthCalledWith(1, {
      credential,
      url: `${API_ORIGIN}/v1/jobs/job:one`,
      expectedApiOrigin: API_ORIGIN
    });
    expect(get).toHaveBeenNthCalledWith(2, {
      credential,
      url: `${API_ORIGIN}/v1/jobs/job:one/analysis-results/${route.analysisResultRef}`,
      expectedApiOrigin: API_ORIGIN
    });
    expect(runJobRead).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedApiOrigin: API_ORIGIN,
        signal: controller.signal,
        signedRequest: expect.objectContaining({
          url: `${API_ORIGIN}/v1/jobs/job:one`
        })
      })
    );
    expect(runJobRead.mock.invocationCallOrder[0]).toBeLessThan(
      get.mock.invocationCallOrder[1]!
    );
    expect(runJobAnalysisResultRead).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedApiOrigin: API_ORIGIN,
        signal: controller.signal,
        signedRequest: expect.objectContaining({
          url: `${API_ORIGIN}/v1/jobs/job:one/analysis-results/${route.analysisResultRef}`
        })
      })
    );
  });

  it("reports a missing credential without sending a request", async () => {
    const runJobAnalysisResultRead = vi.fn();
    const runJobRead = vi.fn();
    const result = await prepareResultViewerReads(
      route,
      { nmrApiOrigin: API_ORIGIN },
      viewerPorts({ credentials: [], runJobRead, runJobAnalysisResultRead }),
      new AbortController().signal
    );

    expect(result).toEqual({
      status: "error",
      message: "The requested credential is not saved for this API. Open the workspace and import this user's credential, then retry."
    });
    expect(runJobRead).not.toHaveBeenCalled();
    expect(runJobAnalysisResultRead).not.toHaveBeenCalled();
  });

  it("reports unavailable credential storage before preparing signed reads", async () => {
    const runJobRead = vi.fn();
    const runJobAnalysisResultRead = vi.fn();
    const get = vi.fn();
    const ports = viewerPorts({ credentials: [], runJobRead, runJobAnalysisResultRead, get });
    const result = await prepareResultViewerReads(route, { nmrApiOrigin: API_ORIGIN }, {
      ...ports,
      rememberedSigningCredentialStore: {
        ...ports.rememberedSigningCredentialStore,
        read: async () => { throw new DOMException("Storage denied", "SecurityError"); }
      }
    }, new AbortController().signal);
    expect(result).toEqual({ status: "error",
      message: "This page could not read the saved user credential from browser storage. Allow storage for this site, then retry." });
    expect(get).not.toHaveBeenCalled();
    expect(runJobRead).not.toHaveBeenCalled();
    expect(runJobAnalysisResultRead).not.toHaveBeenCalled();
  });

  it("refuses an ambiguous browser-local credential reference", async () => {
    const credential = await importClientSigningJson(CLIENT_SIGNING_JSON);
    const secondFingerprint =
      `${credential.publicKeyFingerprint.startsWith("A") ? "B" : "A"}` +
      credential.publicKeyFingerprint.slice(1);
    if (!isEd25519PublicKeyFingerprint(secondFingerprint)) {
      throw new Error("Invalid test public-key fingerprint.");
    }
    const second = {
      ...credential,
      publicKeyFingerprint: secondFingerprint
    };
    const runJobAnalysisResultRead = vi.fn();
    const runJobRead = vi.fn();
    const result = await prepareResultViewerReads(
      route,
      { nmrApiOrigin: API_ORIGIN },
      viewerPorts({
        credentials: [
          { apiOrigin: API_ORIGIN, credential },
          { apiOrigin: API_ORIGIN, credential: second }
        ],
        runJobRead,
        runJobAnalysisResultRead
      }),
      new AbortController().signal
    );

    expect(result).toEqual({
      status: "error",
      message: "More than one saved credential matches this link."
    });
    expect(runJobRead).not.toHaveBeenCalled();
    expect(runJobAnalysisResultRead).not.toHaveBeenCalled();
  });

  it("keeps the result available when Job details fail", async () => {
    const credential = await importClientSigningJson(CLIENT_SIGNING_JSON);
    const result = successfulResult();

    const preparation = await prepareResultViewerReads(
      route,
      { nmrApiOrigin: API_ORIGIN },
      viewerPorts({
        credentials: [{ apiOrigin: API_ORIGIN, credential }],
        runJobRead: async () => ({
          status: "network-error",
          message: "Job-read request failed."
        }),
        runJobAnalysisResultRead: async () => result
      }),
      new AbortController().signal
    );
    if (preparation.status !== "ready") {
      throw new Error("Expected prepared viewer reads.");
    }
    await expect(preparation.readJob(new AbortController().signal)).resolves.toEqual({
        status: "error",
        message: "Job-read request failed."
    });
    await expect(preparation.readResult(new AbortController().signal)).resolves.toEqual(result);
  });

  it("keeps Job details available when the result fails", async () => {
    const credential = await importClientSigningJson(CLIENT_SIGNING_JSON);
    const job = successfulJob();

    const preparation = await prepareResultViewerReads(
      route,
      { nmrApiOrigin: API_ORIGIN },
      viewerPorts({
        credentials: [{ apiOrigin: API_ORIGIN, credential }],
        runJobRead: async () => job,
        runJobAnalysisResultRead: async () => ({
          status: "network-error",
          message: "Result request failed."
        })
      }),
      new AbortController().signal
    );
    if (preparation.status !== "ready") {
      throw new Error("Expected prepared viewer reads.");
    }
    await expect(preparation.readJob(new AbortController().signal)).resolves.toEqual(job);
    await expect(preparation.readResult(new AbortController().signal)).resolves.toEqual({
        status: "error",
        message: "Result request failed."
    });
  });

  it("does not start the result read after the load is stopped", async () => {
    const credential = await importClientSigningJson(CLIENT_SIGNING_JSON);
    const controller = new AbortController();
    const runJobAnalysisResultRead = vi.fn();

    const preparation = await prepareResultViewerReads(
      route,
      { nmrApiOrigin: API_ORIGIN },
      viewerPorts({
        credentials: [{ apiOrigin: API_ORIGIN, credential }],
        runJobRead: async () => successfulJob(),
        runJobAnalysisResultRead
      }),
      controller.signal
    );
    if (preparation.status !== "ready") {
      throw new Error("Expected prepared viewer reads.");
    }
    controller.abort();
    await expect(preparation.readJob(controller.signal)).resolves.toBeUndefined();
    await expect(preparation.readResult(controller.signal)).resolves.toBeUndefined();
    expect(runJobAnalysisResultRead).not.toHaveBeenCalled();
  });
});

function viewerPorts({
  credentials,
  runJobRead = async () => successfulJob(),
  runJobAnalysisResultRead,
  get = async (input) => (await signedTestGet(input.url)).signedRequest
}: {
  credentials: Awaited<ReturnType<
    ResultViewerPorts["rememberedSigningCredentialStore"]["read"]
  >>["credentials"];
  runJobRead?: ResultViewerPorts["runJobRead"];
  runJobAnalysisResultRead: ResultViewerPorts["runJobAnalysisResultRead"];
  get?: ResultViewerPorts["signedRequestPreparer"]["get"];
}): ResultViewerPorts {
  const base = testWorkspacePorts();
  return {
    signedRequestPreparer: { get },
    rememberedSigningCredentialStore: {
      ...base.rememberedSigningCredentialStore,
      read: async () => ({ revision: 1, credentials })
    },
    runJobRead,
    runJobAnalysisResultRead
  };
}

function successfulJob(): Extract<JobReadResult, { status: "success" }> {
  return {
    status: "success",
    httpStatus: 200,
    response: {
      schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
      job: jobSnapshot({ jobRef: route.jobRef }),
      specification: testJobSpecification("Reference analysis input")
    }
  };
}

function successfulResult(): Extract<
  JobAnalysisResultReadResult,
  { status: "success" }
> {
  return {
    status: "success",
    httpStatus: 200,
    response: {
      schemaId: JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID,
      jobRef: route.jobRef,
      analysisResultRef: route.analysisResultRef,
      executionAttemptRef: executionAttemptRef(
        `execution_attempt:sha256:${"b".repeat(64)}`
      ),
      providerRef: providerRef("provider:test"),
      resultSchemaId: testResultSchemaId("nmr.result.v1"),
      resultFingerprint: requireSha256Fingerprint(
        "test fingerprint",
        `sha256:${"c".repeat(64)}`
      ),
      resultByteLength: 5,
      createdAt: "2026-08-22T10:00:00Z",
      canonicalResultBase64: testCanonicalBase64("aGVsbG8=")
    }
  };
}
