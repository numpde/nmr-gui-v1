/** Serializes complete-set attachment edits; uncertain updates require a fresh read of the original Job before further changes. */
import { createPublishedStateController } from "../../ui/published-state-controller";
import { JOB_UPLOAD_SET_MAX_ITEMS, type JobUploadSet } from "../../api/job-upload-set";
import type { UploadRef } from "../../api/upload-metadata";
import { sameJobRequestScope, type JobRequestScope } from "./job-request-scope";
import {
  jobUploadSetIsChanging,
  sameJobUploadRecoveryAuthority,
  type JobUploadSetState,
  type JobUploadSetReady,
  type JobUploadSetReplacement,
  type JobUploadSetRecovery
} from "./job-upload-set-state";

type ReadAttempt = Readonly<{ status: "reading"; scope: JobRequestScope }>;

/** Admits edits from the exact complete-set observation and preserves original authority for readback after an interrupted handoff. */
export function createJobUploadSetController() {
  const state = createPublishedStateController<JobUploadSetState>({
    view: { status: "idle" }, recovery: null
  });

  function owns(
    candidate: JobUploadSetState["view"],
    scope: JobRequestScope | undefined
  ): boolean {
    return state.read().view === candidate && candidate.status !== "idle" &&
      scope !== undefined && sameJobRequestScope(candidate.scope, scope);
  }

  function beginRead(scope: JobRequestScope): ReadAttempt | undefined {
    if (state.read().view.status === "reading" || jobUploadSetIsChanging(state.read())) {
      return undefined;
    }
    const attempt: ReadAttempt = { status: "reading", scope };
    state.publish({ ...state.read(), view: attempt });
    return attempt;
  }

  function completeRead(
    candidate: ReadAttempt,
    scope: JobRequestScope | undefined,
    refs: JobUploadSet
  ): void {
    if (!owns(candidate, scope)) return;
    const recovery = state.read().recovery;
    state.publish({
      view: { status: "ready", scope: candidate.scope, uploadRefs: refs },
      recovery: recovery !== null &&
        sameJobUploadRecoveryAuthority(recovery.scope, candidate.scope)
        ? null : recovery
    });
  }

  function beginReplace(
    candidate: JobUploadSetReady,
    scope: JobRequestScope,
    ref: UploadRef,
    action: "attach" | "detach"
  ): JobUploadSetReplacement | undefined {
    const attach = action === "attach";
    if (!owns(candidate, scope) || state.read().recovery !== null ||
      candidate.uploadRefs.includes(ref) === attach) return undefined;
    const intended = attach
      ? [...candidate.uploadRefs, ref].sort()
      : candidate.uploadRefs.filter((item) => item !== ref);
    if (intended.length > JOB_UPLOAD_SET_MAX_ITEMS) return undefined;
    const attempt: JobUploadSetReplacement = {
      status: "preparing", scope,
      uploadRefs: candidate.uploadRefs,
      intended: Object.freeze(intended)
    };
    state.publish({ view: attempt, recovery: null });
    return attempt;
  }

  function handoff(
    candidate: JobUploadSetReplacement,
    scope: JobRequestScope | undefined
  ): JobUploadSetReplacement | undefined {
    if (!owns(candidate, scope) || candidate.status !== "preparing") return undefined;
    const attempt: JobUploadSetReplacement = { ...candidate, status: "updating" };
    state.publish({ ...state.read(), view: attempt });
    return attempt;
  }

  function failReplace(
    candidate: JobUploadSetReplacement,
    scope: JobRequestScope | undefined,
    message: string,
    unconfirmed: boolean
  ): void {
    if (!owns(candidate, scope)) return;
    state.publish({
      view: { status: "error", scope: candidate.scope, message },
      recovery: unconfirmed
        ? { scope: candidate.scope, message }
        : null
    });
  }

  function resetForContext(): void {
    const current = state.read();
    const recovery = current.view.status === "updating"
      ? {
          scope: current.view.scope,
          message: "The GUI stopped waiting for the attachment update. Read this Job's current attachments before changing them."
        }
      : current.recovery;
    state.publish({ view: { status: "idle" }, recovery });
  }

  return {
    read: state.read,
    subscribe: state.subscribe,
    owns,
    beginRead,
    completeRead,
    beginReplace,
    handoff,
    failReplace,
    resetForContext,
    failRead: (candidate: ReadAttempt, scope: JobRequestScope | undefined, message: string) => {
      if (owns(candidate, scope)) {
        state.publish({ ...state.read(), view: { status: "error", scope: candidate.scope, message } });
      }
    },
    completeReplace: (candidate: JobUploadSetReplacement, scope: JobRequestScope | undefined, refs: JobUploadSet) => {
      if (owns(candidate, scope)) {
        state.publish({ view: { status: "ready", scope: candidate.scope, uploadRefs: refs }, recovery: null });
      }
    },
    discardRecovery: (candidate: JobUploadSetRecovery) => {
      if (state.read().recovery === candidate) {
        state.publish({ ...state.read(), recovery: null });
      }
    }
  };
}

export type JobUploadSetController = ReturnType<typeof createJobUploadSetController>;
