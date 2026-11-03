/** Owns deletion preparation, handoff and recovery; stale candidates cannot advance an attempt. */
import { createPublishedStateController } from "../../ui/published-state-controller";
import type { ProjectRequestScope } from "./project-request-scope";
import { uploadDeletionIsActive, uploadDeletionMatchesScope, type UploadDeletionState,
  type UploadDeletionTarget, type UploadDeletionAttempt, type UploadDeletionRecovery, type UploadDeletionCommitted } from "./upload-deletion-state";

export function createUploadDeletionController() {
  const state = createPublishedStateController<UploadDeletionState>({ status: "idle" });
  function prepare(target: UploadDeletionTarget, resume: UploadDeletionAttempt["resume"]): UploadDeletionAttempt {
    const attempt: UploadDeletionAttempt = { status: "preparing", target, resume };
    state.publish(attempt);
    return attempt;
  }
  function recover(candidate: UploadDeletionAttempt, message: string, retry?: "blocked"): UploadDeletionRecovery | undefined {
    if (state.read() !== candidate) return;
    const recovery: UploadDeletionRecovery = { status: "unconfirmed", target: candidate.target, message, ...(retry === undefined ? {} : { retry }) };
    state.publish(recovery);
    return recovery;
  }
  function clear(candidate: UploadDeletionState): void {
    if (state.read() === candidate) state.publish({ status: "idle" });
  }
  return {
    read: state.read, subscribe: state.subscribe, recover, clear,
    begin: (target: UploadDeletionTarget) => state.read().status === "idle" ? prepare(target, "initial") : undefined,
    retry: (candidate: UploadDeletionRecovery, scope: ProjectRequestScope) =>
      state.read() === candidate && candidate.retry !== "blocked" && uploadDeletionMatchesScope(candidate.target, scope)
        ? prepare({ ...candidate.target, scope }, "unconfirmed") : undefined,
    owns: (candidate: UploadDeletionAttempt) => state.read() === candidate,
    handoff: (candidate: UploadDeletionAttempt): UploadDeletionAttempt | undefined => {
      if (state.read() !== candidate || candidate.status !== "preparing") return undefined;
      const running: UploadDeletionAttempt = { ...candidate, status: "running" };
      state.publish(running);
      return running;
    },
    commit: (candidate: UploadDeletionAttempt): Readonly<{ state: UploadDeletionCommitted; failures: readonly unknown[] }> | undefined => {
      if (state.read() !== candidate || candidate.status !== "running") return;
      const committed: UploadDeletionCommitted = { status: "committed", target: candidate.target };
      const failures: unknown[] = [];
      try { state.publish(committed); } catch (cause) { failures.push(cause); }
      return { state: committed, failures };
    },
    interrupt: () => {
      const current = state.read();
      if (!uploadDeletionIsActive(current) || current.status === "committed") return;
      const attempt = current;
      if (attempt.status === "preparing" && attempt.resume === "initial") {
        clear(attempt);
        return;
      }
      return recover(attempt, "Stopped waiting. Upload deletion remains unconfirmed; the API may have deleted it.");
    }
  };
}
export type UploadDeletionController = ReturnType<typeof createUploadDeletionController>;
