import type { UploadDownloadOpening } from "./upload-download-target";
import type { runInvitationAcceptance } from "../../api/invitation-acceptance";
import type { runUploadDescriptionUpdate } from "../../api/upload-description-update";
import type { runUploadDownloadAccess } from "../../api/upload-download";
import type { runUploadRead } from "../../api/upload-read";
import type { runUploadDeletion } from "../../api/upload-deletion";
import type { runJobUploadSetRead, runJobUploadSetReplace } from "../../api/job-upload-set";
import type { runUploadCreate, runUploadPublishCapability, runUploadFinalize } from "../../api/upload-transfer-api";
import type { runUploadBytePublication } from "../../api/upload-byte-publication";
import type { OperationRef } from "../../api/operation-ref";
import type { runUploadList } from "../../api/upload-list";
import type { runAnalysisKindList } from "../../api/analysis-kind-list";
import type { runAnalysisProviderList } from "../../api/analysis-provider-list";
import type { runAuthenticationVerification } from "../../api/authentication-verification";
import type { runJobAnalysisResultList } from "../../api/job-analysis-result-list";
import type { runJobAnalysisResultRead } from "../../api/job-analysis-result-read";
import type { runJobCancellation } from "../../api/job-cancellation";
import type { runJobDeletion } from "../../api/job-deletion";
import type { runJobCreate } from "../../api/job-create";
import type { runJobDescriptionUpdate } from "../../api/job-description-update";
import type { runJobStateUpdate } from "../../api/job-state-update";
import type { runJobExecutionAttemptList } from "../../api/job-execution-attempt-list";
import type { runJobList } from "../../api/job-list";
import type { runJobRead } from "../../api/job-read";
import type { runJobProviderSelectionRead } from "../../api/job-provider-selection-read";
import type { runJobProviderSelectionUpdate } from "../../api/job-provider-selection-update";
import type { runProjectUsage } from "../../api/project-usage";
import type { runProjectList } from "../../api/project-list";
import type {
  ByteBoundedClientSigningDocumentText,
  ImportedSigningCredential
} from "../../auth/client-signing-credential";
import type { RememberedSigningCredentialStore } from "../../auth/remembered-signing-credential";
import type {
  buildRfc9421SigningMaterial,
  signRfc9421SigningMaterial
} from "../../auth/rfc9421-signing";
import type { JobCreateIdentity } from "./job-create-workflow";

type WorkspaceRunner<Runner> = Runner extends (
  ...arguments_: infer Arguments
) => infer Result
  ? (request: Arguments[0]) => Result
  : never;

export type WorkspacePorts = Readonly<{
  runInvitationAcceptance: WorkspaceRunner<typeof runInvitationAcceptance>;
  importClientSigningJson: (
    jsonText: ByteBoundedClientSigningDocumentText
  ) => Promise<ImportedSigningCredential>;
  rememberedSigningCredentialStore: RememberedSigningCredentialStore;
  buildSigningMaterial: (
    input: Parameters<typeof buildRfc9421SigningMaterial>[0]
  ) => ReturnType<typeof buildRfc9421SigningMaterial>;
  signSigningMaterial: (
    credential: Parameters<typeof signRfc9421SigningMaterial>[0],
    material: Parameters<typeof signRfc9421SigningMaterial>[1]
  ) => ReturnType<typeof signRfc9421SigningMaterial>;
  createJobSubmissionIdentity: () => JobCreateIdentity;
  runAuthenticationVerification: WorkspaceRunner<
    typeof runAuthenticationVerification
  >;
  runJobCreate: WorkspaceRunner<typeof runJobCreate>;
  runJobDescriptionUpdate: WorkspaceRunner<typeof runJobDescriptionUpdate>;
  runJobStateUpdate: WorkspaceRunner<typeof runJobStateUpdate>;
  runJobExecutionAttemptList: WorkspaceRunner<
    typeof runJobExecutionAttemptList
  >;
  runJobCancellation: WorkspaceRunner<typeof runJobCancellation>;
  runJobDeletion: WorkspaceRunner<typeof runJobDeletion>;
  runJobList: WorkspaceRunner<typeof runJobList>;
  runJobRead: WorkspaceRunner<typeof runJobRead>;
  createUploadOperationRef: () => OperationRef;
  runUploadCreate: WorkspaceRunner<typeof runUploadCreate>;
  runUploadPublishCapability: WorkspaceRunner<typeof runUploadPublishCapability>;
  runUploadFinalize: WorkspaceRunner<typeof runUploadFinalize>;
  runUploadBytePublication: WorkspaceRunner<typeof runUploadBytePublication>;
  runJobUploadSetRead: WorkspaceRunner<typeof runJobUploadSetRead>;
  runJobUploadSetReplace: WorkspaceRunner<typeof runJobUploadSetReplace>;
  runUploadDescriptionUpdate: WorkspaceRunner<typeof runUploadDescriptionUpdate>;
  runUploadDownloadAccess: WorkspaceRunner<typeof runUploadDownloadAccess>;
  openUploadDownload: () => UploadDownloadOpening;
  runUploadRead: WorkspaceRunner<typeof runUploadRead>;
  runUploadList: WorkspaceRunner<typeof runUploadList>;
  runUploadDeletion: WorkspaceRunner<typeof runUploadDeletion>;
  runProjectUsage: WorkspaceRunner<typeof runProjectUsage>;
  runProjectList: WorkspaceRunner<typeof runProjectList>;
  runAnalysisKindList: WorkspaceRunner<typeof runAnalysisKindList>;
  runAnalysisProviderList: WorkspaceRunner<typeof runAnalysisProviderList>;
  runJobProviderSelectionRead: WorkspaceRunner<
    typeof runJobProviderSelectionRead
  >;
  runJobProviderSelectionUpdate: WorkspaceRunner<
    typeof runJobProviderSelectionUpdate
  >;
  runJobAnalysisResultList: WorkspaceRunner<typeof runJobAnalysisResultList>;
  runJobAnalysisResultRead: WorkspaceRunner<typeof runJobAnalysisResultRead>;
}>;
