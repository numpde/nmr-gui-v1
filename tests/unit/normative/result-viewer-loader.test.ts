import { describe, expect, it, vi } from "vitest";

import { JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID } from "../../../src/api/contract";
import type { JobAnalysisResultReadResult } from "../../../src/api/job-analysis-result-read";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireSha256Fingerprint } from "../../../src/api/sha256-fingerprint";
import { importClientSigningJson } from "../../../src/auth/client-signing-credential";
import { isEd25519PublicKeyFingerprint } from "../../../src/auth/ed25519-key";
import {
  loadResultViewer,
  type ResultViewerPorts
} from "../../../src/features/result-viewer/result-viewer-loader";
import type { ResultViewerRoute } from "../../../src/features/result-viewer/result-viewer-route";
import { testCanonicalBase64 } from "../helpers/canonical-base64";
import {
  CLIENT_SIGNING_CREDENTIAL_ID,
  CLIENT_SIGNING_JSON
} from "../helpers/client-signing-credential";
import {
  analysisResultRef,
  executionAttemptRef
} from "../helpers/public-api-refs";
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
    const response = successfulResult();
    const runJobAnalysisResultRead = vi.fn(
      async (): Promise<JobAnalysisResultReadResult> => response
    );
    const get = vi.fn<
      ResultViewerPorts["signedRequestPreparer"]["get"]
    >(async (input) => (await signedTestGet(input.url)).signedRequest);
    const ports = viewerPorts({
      credentials: [{ apiOrigin: API_ORIGIN, credential }],
      runJobAnalysisResultRead,
      get
    });

    await expect(loadResultViewer(
      route,
      { nmrApiOrigin: API_ORIGIN },
      ports,
      new AbortController().signal
    )).resolves.toEqual(response);
    expect(get).toHaveBeenCalledWith({
      credential,
      url: `${API_ORIGIN}/v1/jobs/job:one/analysis-results/${route.analysisResultRef}`,
      expectedApiOrigin: API_ORIGIN
    });
    expect(runJobAnalysisResultRead).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedApiOrigin: API_ORIGIN,
        signedRequest: expect.objectContaining({
          url: `${API_ORIGIN}/v1/jobs/job:one/analysis-results/${route.analysisResultRef}`
        })
      })
    );
  });

  it("reports a missing credential without sending a request", async () => {
    const runJobAnalysisResultRead = vi.fn();
    const result = await loadResultViewer(
      route,
      { nmrApiOrigin: API_ORIGIN },
      viewerPorts({ credentials: [], runJobAnalysisResultRead }),
      new AbortController().signal
    );

    expect(result).toEqual({
      status: "error",
      message: "The requested credential is not saved for this API."
    });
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
    const result = await loadResultViewer(
      route,
      { nmrApiOrigin: API_ORIGIN },
      viewerPorts({
        credentials: [
          { apiOrigin: API_ORIGIN, credential },
          { apiOrigin: API_ORIGIN, credential: second }
        ],
        runJobAnalysisResultRead
      }),
      new AbortController().signal
    );

    expect(result).toEqual({
      status: "error",
      message: "More than one saved credential matches this link."
    });
    expect(runJobAnalysisResultRead).not.toHaveBeenCalled();
  });
});

function viewerPorts({
  credentials,
  runJobAnalysisResultRead,
  get = async (input) => (await signedTestGet(input.url)).signedRequest
}: {
  credentials: Awaited<ReturnType<
    ResultViewerPorts["rememberedSigningCredentialStore"]["read"]
  >>["credentials"];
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
    runJobAnalysisResultRead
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
