import { runUploadDescriptionUpdate } from "../../api/upload-description-update";
import { runInvitationAcceptance } from "../../api/invitation-acceptance";
import { runUploadDownloadAccess } from "../../api/upload-download";
import { openUploadDownload } from "./browser-upload-download";
import { runUploadRead } from "../../api/upload-read";
import { runUploadDeletion } from "../../api/upload-deletion";
import { runJobUploadSetRead, runJobUploadSetReplace } from "../../api/job-upload-set";
import { runUploadCreate, runUploadPublishCapability, runUploadFinalize } from "../../api/upload-transfer-api";
import { runUploadBytePublication } from "../../api/upload-byte-publication";
import { runUploadList } from "../../api/upload-list";
import { runAnalysisKindList } from "../../api/analysis-kind-list";
import { runAnalysisProviderList } from "../../api/analysis-provider-list";
import { runAuthenticationVerification } from "../../api/authentication-verification";
import { runJobAnalysisResultList } from "../../api/job-analysis-result-list";
import { runJobAnalysisResultRead } from "../../api/job-analysis-result-read";
import { runJobCancellation } from "../../api/job-cancellation";
import { runJobDeletion } from "../../api/job-deletion";
import { runJobCreate } from "../../api/job-create";
import { createOperationRef } from "../../api/create-operation-ref";
import { runJobDescriptionUpdate } from "../../api/job-description-update";
import { runJobStateUpdate } from "../../api/job-state-update";
import { runJobExecutionAttemptList } from "../../api/job-execution-attempt-list";
import { runJobList } from "../../api/job-list";
import { runJobRead } from "../../api/job-read";
import { runJobProviderSelectionRead } from "../../api/job-provider-selection-read";
import { runJobProviderSelectionUpdate } from "../../api/job-provider-selection-update";
import { runProjectUsage } from "../../api/project-usage";
import { runProjectList } from "../../api/project-list";
import { importClientSigningJson } from "../../auth/client-signing-credential";
import {
  browserRememberedSigningCredentialStore
} from "../../auth/remembered-signing-credential";
import {
  buildRfc9421SigningMaterial,
  signRfc9421SigningMaterial
} from "../../auth/rfc9421-signing";
import type { WorkspacePorts } from "./workspace-ports";

export const BROWSER_WORKSPACE_PORTS = Object.freeze({
  runInvitationAcceptance,
  importClientSigningJson,
  rememberedSigningCredentialStore: browserRememberedSigningCredentialStore,
  buildSigningMaterial: buildRfc9421SigningMaterial,
  signSigningMaterial: signRfc9421SigningMaterial,
  createJobSubmissionIdentity: () => ({
    operationRef: createOperationRef("job-create")
  }),
  runAuthenticationVerification,
  runJobCreate,
  runJobDescriptionUpdate,
  runJobStateUpdate,
  runJobExecutionAttemptList,
  runJobCancellation,
  runJobDeletion,
  runJobList,
  runJobRead,
  createUploadOperationRef: () => createOperationRef("upload-create"),
  runUploadCreate, runUploadPublishCapability, runUploadFinalize, runUploadBytePublication,
  runJobUploadSetRead, runJobUploadSetReplace,
  runUploadDescriptionUpdate,
  runUploadDownloadAccess, openUploadDownload,
  runUploadRead,
  runUploadList,
  runUploadDeletion,
  runProjectUsage,
  runProjectList,
  runAnalysisKindList,
  runAnalysisProviderList,
  runJobProviderSelectionRead,
  runJobProviderSelectionUpdate,
  runJobAnalysisResultList,
  runJobAnalysisResultRead
} satisfies WorkspacePorts);
