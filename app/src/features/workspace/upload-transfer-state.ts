import type { UploadTransferProblem } from "../../api/upload-byte-publication";
/** Retains the original File and reservation for Project-scoped recovery; Job selection does not own this transfer. */
import type { UploadFinalization, UploadReceipt, UploadReservation } from "../../api/upload-transfer-api";
import type { SignedJsonMutationFailure } from "../../api/signed-json-mutation-failure";
import type { ProjectRequestScope } from "./project-request-scope";

export type UploadTransferFailure = (SignedJsonMutationFailure & { transferProblem?: UploadTransferProblem }) | Readonly<{
  status: "not-sent"; message: string; httpStatus?: never; evidence?: never;
}>;

export type UploadTransfer = Readonly<{
  scope: ProjectRequestScope;
  file: File;
  reservation: UploadReservation;
  body: string;
  uncertainties?: readonly Readonly<{ scope: ProjectRequestScope; step: UploadTransferStep; operationRef: UploadReservation["operationRef"]; failure: UploadTransferFailure }>[] | undefined;
  publicationConfirmed?: true;
  previousUploadRefs?: readonly UploadReceipt["uploadRef"][];
}>;
export type UploadTransferStep =
  | Readonly<{ kind: "reserve" }>
  | Readonly<{ kind: "publish" | "finalize"; upload: UploadReceipt }>;
export type UploadTransferRunning = Readonly<{
  status: "running"; transfer: UploadTransfer; step: UploadTransferStep;
}>;
export type UploadTransferRecovery = Readonly<{
  status: "recovery"; transfer: UploadTransfer; step: UploadTransferStep;
  failure: UploadTransferFailure;
  retry: "same-step" | "republish" | "operator" | "new-upload";
}>;
export type UploadTransferState =
  | Readonly<{ status: "idle" }>
  | UploadTransferRunning
  | UploadTransferRecovery
  | Readonly<{ status: "success"; scope: ProjectRequestScope; upload: UploadFinalization; uncertainties?: UploadTransfer["uncertainties"] }>;

/** Credential revision may change on reimport; recovery still requires the original user, API and Project. */
export function uploadRecoveryMatchesScope(recovery: UploadTransferRecovery, scope: ProjectRequestScope): boolean {
  const original = recovery.transfer.scope;
  return original.apiOrigin === scope.apiOrigin && original.projectRef === scope.projectRef && original.principalRef === scope.principalRef;
}

export function uploadTransferHasLocalRecovery(state: UploadTransferState): boolean {
  return state.status === "running" || state.status === "recovery";
}
