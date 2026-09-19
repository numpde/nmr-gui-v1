import { useMemo, useState } from "react";

import {
  ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
  JOB_LIST_RESPONSE_SCHEMA_ID,
  PROJECT_LIST_RESPONSE_SCHEMA_ID
} from "../../../src/api/contract";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireOperationRef } from "../../../src/api/operation-ref";
import { importClientSigningJson } from "../../../src/auth/client-signing-credential";
import type { RememberedSigningCredentialStore } from "../../../src/auth/remembered-signing-credential";
import {
  buildRfc9421SigningMaterial,
  signRfc9421SigningMaterial
} from "../../../src/auth/rfc9421-signing";
import type { ApiRuntimeConfig } from "../../../src/config/runtime-config";
import {
  Workspace as RuntimeWorkspace
} from "../../../src/features/workspace/Workspace";
import {
  PanelWorkspaceView
} from "../../../src/features/workspace/PanelWorkspace";
import type { WorkspaceView } from "../../../src/features/workspace/workspace-view";
import type { JobCreateIdentity } from "../../../src/features/workspace/job-create-workflow";
import type { WorkspacePorts } from "../../../src/features/workspace/workspace-ports";
import type { WorkspaceOutcomeReporting } from "../../../src/features/workspace/workspace-view";
import { analysisKindRef, projectRef } from "./public-api-refs";

function unavailablePort(name: keyof WorkspacePorts): never {
  throw new Error(`Test Workspace port is not configured: ${name}`);
}

function deterministicJobSubmissionIdentity(): () => JobCreateIdentity {
  let sequence = 0;
  return () => {
    sequence += 1;
    return {
      jobRef: requireJobRef(
        "test Job reference",
        `job:${sequence.toString(16).padStart(32, "0")}`
      ),
      operationRef: requireOperationRef(
        "test operation reference",
        `operation:${sequence}`
      )
    };
  };
}

function inertCredentialStore(): RememberedSigningCredentialStore {
  let snapshot: Awaited<ReturnType<RememberedSigningCredentialStore["read"]>> = {
    revision: 0,
    credentials: []
  };
  return {
    read: async () => snapshot,
    remember: async (expectedRevision, credential) => {
      if (expectedRevision !== snapshot.revision) {
        return { kind: "conflict", snapshot };
      }
      snapshot = {
        revision: snapshot.revision + 1,
        credentials: [...snapshot.credentials, credential]
      };
      return { kind: "applied", snapshot };
    },
    remove: async (expectedRevision, identity) => {
      if (expectedRevision !== snapshot.revision) {
        return { kind: "conflict", snapshot };
      }
      snapshot = {
        revision: snapshot.revision + 1,
        credentials: snapshot.credentials.filter((remembered) =>
          remembered.apiOrigin !== identity.apiOrigin ||
          remembered.credential.credentialId !== identity.credentialId ||
          remembered.credential.publicKeyFingerprint !==
            identity.publicKeyFingerprint
        )
      };
      return { kind: "applied", snapshot };
    }
  };
}

function baseTestWorkspacePorts(): WorkspacePorts {
  return {
    importClientSigningJson,
    rememberedSigningCredentialStore: inertCredentialStore(),
    buildSigningMaterial: buildRfc9421SigningMaterial,
    signSigningMaterial: signRfc9421SigningMaterial,
    createJobSubmissionIdentity: deterministicJobSubmissionIdentity(),
    createUploadOperationRef: () => requireOperationRef("test upload operation", "operation:upload-create:test"),
    runUploadCreate: async () => ({ status: "unconfirmed", message: "Upload create not configured in this test." }),
    runUploadPublishCapability: async () => ({ status: "unconfirmed", message: "Upload publication not configured in this test." }),
    runUploadFinalize: async () => ({ status: "unconfirmed", message: "Upload finalization not configured in this test." }),
    runUploadBytePublication: async () => ({ status: "unconfirmed", message: "Byte publication not configured in this test." }),
    runJobUploadSetRead: async () => ({ status: "success", httpStatus: 200, response: [] }),
    runJobUploadSetReplace: async () => ({ status: "unconfirmed", message: "Attachment replacement not configured in this test." }),
    runUploadDescriptionUpdate: async () => ({ status: "rejected", message: "Not configured" }),
    runUploadDownloadAccess: async () => ({ status: "rejected", message: "Not configured" }),
    runUploadByteDownload: async () => ({ status: "failed", message: "Not configured" }),
    chooseUploadDownloadFile: async () => ({ status: "cancelled" }),
    runUploadRead: async () => ({ status: "network-error", message: "Upload read not configured in this test." }),
    runUploadList: async () => ({ status: "success", httpStatus: 200, response: { uploads: [], nextCursor: null } }),
    runProjectList: async () => ({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
        projects: [
          { projectRef: projectRef("project:alpha"), description: "Alpha" },
          { projectRef: projectRef("project:next"), description: "Next" }
        ],
        nextCursor: null
      }
    }),
    runAnalysisKindList: async (request) => ({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
        projectRef: projectRef(
          new URL(request.signedRequest.url).searchParams.get("project_ref")
        ),
        analysisKinds: [
          { analysisKindRef: analysisKindRef("nmr"), name: "NMR" },
          { analysisKindRef: analysisKindRef("nmr_short"), name: "NMR short" }
        ],
        nextCursor: null
      }
    }),
    runAnalysisProviderList: async () =>
      unavailablePort("runAnalysisProviderList"),
    runJobProviderSelectionRead: async () =>
      unavailablePort("runJobProviderSelectionRead"),
    runJobProviderSelectionUpdate: async () =>
      unavailablePort("runJobProviderSelectionUpdate"),
    runAuthenticationVerification: async () =>
      unavailablePort("runAuthenticationVerification"),
    runJobCreate: async () => unavailablePort("runJobCreate"),
    runJobDescriptionUpdate: async () =>
      unavailablePort("runJobDescriptionUpdate"),
    runJobStateUpdate: async () => unavailablePort("runJobStateUpdate"),
    runJobCancellation: async () => unavailablePort("runJobCancellation"),
    runJobDeletion: async () => unavailablePort("runJobDeletion"),
    runUploadDeletion: async () => unavailablePort("runUploadDeletion"),
    runJobList: async (request) => ({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_LIST_RESPONSE_SCHEMA_ID,
        projectRef: projectRef(
          new URL(request.signedRequest.url).searchParams.get("project_ref")
        ),
        jobs: [],
        nextCursor: null
      }
    }),
    runJobRead: async () => unavailablePort("runJobRead"),
    runJobExecutionAttemptList: async () =>
      unavailablePort("runJobExecutionAttemptList"),
    runJobAnalysisResultList: async () =>
      unavailablePort("runJobAnalysisResultList"),
    runJobAnalysisResultRead: async () =>
      unavailablePort("runJobAnalysisResultRead")
  };
}

export function testWorkspacePorts(): WorkspacePorts {
  return Object.freeze(baseTestWorkspacePorts());
}

export function Workspace({
  runtimeConfig,
  workspacePorts = {},
  view = PanelWorkspaceView,
  outcomeReporting = "inline"
}: {
  runtimeConfig: ApiRuntimeConfig;
  workspacePorts?: Partial<WorkspacePorts>;
  view?: WorkspaceView;
  outcomeReporting?: WorkspaceOutcomeReporting;
}) {
  const [basePorts] = useState(testWorkspacePorts);
  const ports = useMemo(
    () => Object.freeze({ ...basePorts, ...workspacePorts }),
    [basePorts, workspacePorts]
  );
  return (
    <RuntimeWorkspace
      importedCredentialRetention="session-only"
      outcomeReporting={outcomeReporting}
      runtimeConfig={runtimeConfig}
      workspacePorts={ports}
      view={view}
    />
  );
}
