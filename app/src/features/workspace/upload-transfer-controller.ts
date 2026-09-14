/** Owns transfer phases and retry decisions while retaining one reservation and its original File. */
import { createPublishedStateController } from "../../ui/published-state-controller";
import { buildUploadReservationBody, type UploadFinalization, type UploadReservation } from "../../api/upload-transfer-api";
import { isVerifiedProblemResponse } from "../../api/problem-response";
import type { OperationRef } from "../../api/operation-ref";
import type { ProjectRequestScope } from "./project-request-scope";
import { uploadRecoveryMatchesScope, type UploadTransferState, type UploadTransferRunning,
  type UploadTransferStep, type UploadTransferRecovery, type UploadTransferFailure } from "./upload-transfer-state";

/** Captures one File and reservation until completion or explicit discard; stale candidates cannot advance or resume it. */
export function createUploadTransferController() {
  const state = createPublishedStateController<UploadTransferState>({ status: "idle" });
  function begin(scope: ProjectRequestScope, file: File, reservation: UploadReservation): UploadTransferRunning | undefined {
    if (!["idle", "success"].includes(state.read().status)) return undefined;
    const attempt: UploadTransferRunning = { status: "running", step: { kind: "reserve" },
      transfer: { scope, file, reservation, body: buildUploadReservationBody(reservation) } };
    state.publish(attempt);
    return attempt;
  }
  function advance(candidate: UploadTransferRunning, step: UploadTransferStep): UploadTransferRunning | undefined {
    if (state.read() !== candidate) return undefined;
    const next: UploadTransferRunning = { ...candidate, step };
    state.publish(next);
    return next;
  }
  /** Source: uploadFinalize's 500 contract and problem_mapping.py's disclosed storage recovery prerequisites. */
  function recordFailure(candidate: UploadTransferRunning, failure: UploadTransferFailure): void {
    if (state.read() !== candidate) return;
    const code = failure.evidence !== undefined && isVerifiedProblemResponse(failure.evidence)
      ? failure.evidence.problem.code : undefined;
    const diagnosis = failure.httpStatus === 500 || code === "upload_finalize_storage_cleanup_unconfirmed" ||
      code === "upload_finalize_storage_authorization_rejected" || code === "upload_finalize_storage_admission_stopped";
    // Source: operations/errors.py UploadFinalizeBytesAbsent/Incomplete/RemovalScheduled.
    const missingBytes = candidate.step.kind === "finalize" && failure.status === "rejected" &&
      (code === "upload_finalize_bytes_absent" || code === "upload_finalize_bytes_incomplete");
    // UploadPublishAlreadyFinalized/RemovalScheduled likewise prohibit transferring this file to the old Upload.
    const needsNewUpload = failure.status === "rejected" && (candidate.step.kind === "finalize"
      ? code === "upload_finalize_removal_scheduled" : candidate.step.kind === "publish" &&
        (code === "upload_publish_already_finalized" || code === "upload_publish_removal_scheduled"));
    state.publish({ ...candidate, status: "recovery", failure,
      ...(missingBytes ? { step: { ...candidate.step, kind: "publish" as const } } : {}),
      retry: missingBytes ? candidate.transfer.publicationConfirmed ? "operator" : "republish"
        : needsNewUpload ? "new-upload"
        : candidate.step.kind === "finalize" && diagnosis ? "operator" : "same-step" });
  }
  function resume(candidate: UploadTransferRecovery, scope: ProjectRequestScope, action: "retry" | "operator-confirmed", operationRef?: OperationRef): UploadTransferRunning | undefined {
    if (state.read() !== candidate || (candidate.retry === "operator" && action !== "operator-confirmed") || !uploadRecoveryMatchesScope(candidate, scope)) return undefined;
    let transfer = { ...candidate.transfer, scope };
    let step = candidate.step;
    if (candidate.retry === "new-upload") {
      if (action !== "retry" || step.kind === "reserve" || operationRef === undefined || operationRef === transfer.reservation.operationRef) return undefined;
      const reservation = { ...transfer.reservation, operationRef };
      transfer = { scope, file: transfer.file, reservation, body: buildUploadReservationBody(reservation),
        previousUploadRefs: [...(transfer.previousUploadRefs ?? []), step.upload.uploadRef] };
      step = { kind: "reserve" };
    }
    const next: UploadTransferRunning = { status: "running", transfer, step };
    state.publish(next);
    return next;
  }
  /** After interrupted publication, finalize first: the store may already have accepted the bytes. */
  function interrupt(): void {
    const current = state.read();
    if (current.status !== "running") return;
    const candidate = current.step.kind === "publish"
      ? advance(current, { kind: "finalize", upload: current.step.upload })! : current;
    recordFailure(candidate, { status: "unconfirmed", message: "The GUI stopped waiting. Resume in the original Project to check the outcome." });
  }
  return {
    read: state.read, subscribe: state.subscribe, begin, advance, recordFailure, resume, interrupt,
    recordPublicationSuccess: (candidate: UploadTransferRunning): UploadTransferRunning | undefined => {
      if (state.read() !== candidate || candidate.step.kind !== "publish") return undefined;
      const next: UploadTransferRunning = { ...candidate, transfer: { ...candidate.transfer, publicationConfirmed: true },
        step: { kind: "finalize", upload: candidate.step.upload } };
      state.publish(next);
      return next;
    },
    // Source: upload_transfer_http_contract.py storage/filesystem details require diagnosis before further recovery.
    recordPublicationFailure: (candidate: UploadTransferRunning, failure: UploadTransferFailure) => {
      if (state.read() !== candidate || candidate.step.kind !== "publish") return;
      const code = "transferProblem" in failure ? failure.transferProblem?.code : undefined;
      const capacity = code === "upload_transfer_filesystem_full" || code === "upload_transfer_filesystem_quota_exceeded";
      state.publish({ status: "recovery", transfer: candidate.transfer,
        step: { kind: capacity ? "publish" : "finalize", upload: candidate.step.upload }, failure,
        retry: capacity || code === "upload_transfer_publish_effect_uncertain" ||
          code === "upload_transfer_publish_integrity_failed" ? "operator" : "same-step" });
    },
    owns: (candidate: UploadTransferRunning) => state.read() === candidate,
    complete: (candidate: UploadTransferRunning, upload: UploadFinalization) => {
      if (state.read() === candidate) state.publish({ status: "success", scope: candidate.transfer.scope, upload });
    },
    discard: (candidate: UploadTransferRecovery) => {
      if (state.read() === candidate) state.publish({ status: "idle" });
    }
  };
}
export type UploadTransferController = ReturnType<typeof createUploadTransferController>;
