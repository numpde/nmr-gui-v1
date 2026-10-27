/** Owns local attachment edits and Cancel; Save starts one complete-set replacement, with uncertain updates reconciled by reading the original Job. */
import { reconcileResourceValue } from "./resource-revalidation";
import { createPublishedStateController } from "../../ui/published-state-controller";
import { JOB_UPLOAD_SET_MAX_ITEMS, type JobUploadSet } from "../../api/job-upload-set";
import type { UploadMetadata, UploadRef } from "../../api/upload-metadata";
import { sameJobRequestScope, type JobRequestScope } from "./job-request-scope";
import {
  jobUploadSetIsChanging,
  jobUploadSetObservedRefs,
  jobUploadSetNeedsReconciliation,
  jobUploadSetEditChanged,
  jobUploadSetIntendedRefs,
  type JobUploadSetEdit,
  sameJobUploadRecoveryAuthority,
  type JobUploadSetState,
  type JobUploadSetReady,
  type JobUploadSetReplacement,
  type JobUploadSetRecovery
} from "./job-upload-set-state";

type ReadAttempt = Readonly<{ status: "reading"; scope: JobRequestScope; uploadRefs?: JobUploadSet }>;

/** Reconcile before a deliberate complete-set replacement; see the public API JOB_UPLOAD_SET_REPLACE_ROUTE recovery contract. */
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
    if (state.read().view.status === "reading" || state.read().view.status === "editing" || jobUploadSetIsChanging(state.read())) {
      return undefined;
    }
    const previous = jobUploadSetObservedRefs(state.read(), scope);
    const attempt: ReadAttempt = { status: "reading", scope,
      ...(previous === undefined ? {} : { uploadRefs: previous }) };
    state.publish({ ...state.read(), view: attempt });
    return attempt;
  }

  function completeRead(
    candidate: ReadAttempt,
    scope: JobRequestScope | undefined,
    refs: JobUploadSet
  ): void {
    if (!owns(candidate, scope)) return;
    refs = reconcileResourceValue(candidate.uploadRefs ?? refs, refs);
    const recovery = state.read().recovery;
    state.publish({
      view: { status: "ready", scope: candidate.scope, uploadRefs: refs },
      recovery: recovery !== null &&
        sameJobUploadRecoveryAuthority(recovery.scope, candidate.scope)
        ? { ...recovery, observed: refs } : recovery
    });
  }

  function beginEdit(candidate: JobUploadSetReady, scope: JobRequestScope): boolean {
    if (!owns(candidate, scope) || jobUploadSetNeedsReconciliation(state.read())) return false;
    const retained = state.read().recovery?.attempt;
    state.publish({ ...state.read(), view: {
      ...candidate, status: "editing",
      ...(retained === undefined ? { additions: [], removals: [] } : {
        uploadRefs: retained.uploadRefs, observedUploadRefs: candidate.uploadRefs,
        additions: retained.additions,
        removals: retained.uploadRefs.filter((ref) => !retained.intended.includes(ref))
      })
    } });
    return true;
  }

  function attach(candidate: JobUploadSetEdit, scope: JobRequestScope, upload: UploadMetadata): void {
    if (!owns(candidate, scope)) return;
    const intended = jobUploadSetIntendedRefs(candidate);
    if (intended.includes(upload.uploadRef) || intended.length >= JOB_UPLOAD_SET_MAX_ITEMS) return;
    state.publish({ ...state.read(), view: { ...candidate,
      additions: candidate.uploadRefs.includes(upload.uploadRef)
        ? candidate.additions : [...candidate.additions, upload],
      removals: candidate.removals.filter((ref) => ref !== upload.uploadRef)
    } });
  }

  function detach(candidate: JobUploadSetEdit, scope: JobRequestScope, ref: UploadRef): void {
    if (!owns(candidate, scope) || !jobUploadSetIntendedRefs(candidate).includes(ref)) return;
    state.publish({ ...state.read(), view: { ...candidate,
      additions: candidate.additions.filter((upload) => upload.uploadRef !== ref),
      removals: candidate.uploadRefs.includes(ref)
        ? [...candidate.removals, ref] : candidate.removals
    } });
  }

  function cancelEdit(candidate: JobUploadSetEdit): void {
    if (state.read().view !== candidate) return;
    state.publish({ ...state.read(), view: {
      status: "ready", scope: candidate.scope, uploadRefs: candidate.observedUploadRefs ?? candidate.uploadRefs
    } });
  }

  function beginReplace(
    candidate: JobUploadSetEdit,
    scope: JobRequestScope
  ): JobUploadSetReplacement | undefined {
    if (!owns(candidate, scope) || jobUploadSetNeedsReconciliation(state.read()) ||
      !jobUploadSetEditChanged(candidate)) return undefined;
    const attempt: JobUploadSetReplacement = {
      status: "preparing", scope,
      uploadRefs: candidate.uploadRefs,
      observedUploadRefs: candidate.observedUploadRefs ?? candidate.uploadRefs,
      additions: candidate.additions,
      intended: Object.freeze(jobUploadSetIntendedRefs(candidate))
    };
    state.publish({ ...state.read(), view: attempt });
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
      view: { status: "error", scope: candidate.scope, message, messagePlacement: "recovery" },
      recovery: retainAttempt(candidate, message, unconfirmed)
    });
  }

  /** Keep the latest draft distinct from the earlier request whose effect remains unknown. */
  function retainAttempt(attempt: JobUploadSetReplacement, message: string, unconfirmed: boolean): JobUploadSetRecovery {
    return { scope: attempt.scope, message, attempt, latestAttemptOutcome: unconfirmed ? "unconfirmed" : "known",
      uncertainties: [...(state.read().recovery?.uncertainties ?? []), ...(unconfirmed ? [{ message, intended: attempt.intended }] : [])] };
  }

  function resetForContext(): void {
    const current = state.read();
    const recovery = current.view.status === "updating" || current.view.status === "preparing"
      ? retainAttempt(current.view, current.view.status === "updating"
        ? "Stopped waiting for the attachment update. The Job’s attachments may already have changed."
        : "Attachment preparation stopped. No update was sent.", current.view.status === "updating")
      : current.recovery;
    state.publish({ view: { status: "idle" }, recovery });
  }

  return {
    read: state.read,
    subscribe: state.subscribe,
    owns,
    beginRead,
    completeRead,
    beginEdit,
    attach,
    detach,
    restore: (candidate: JobUploadSetEdit, scope: JobRequestScope, ref: UploadRef) => {
      if (!owns(candidate, scope) ||
        (!candidate.removals.includes(ref) && !candidate.observedUploadRefs?.includes(ref)) ||
        jobUploadSetIntendedRefs(candidate).includes(ref) ||
        jobUploadSetIntendedRefs(candidate).length >= JOB_UPLOAD_SET_MAX_ITEMS) return;
      state.publish({ ...state.read(), view: { ...candidate,
        uploadRefs: candidate.uploadRefs.includes(ref) ? candidate.uploadRefs : [...candidate.uploadRefs, ref],
        removals: candidate.removals.filter((item) => item !== ref)
      } });
    },
    cancelEdit,
    beginReplace,
    handoff,
    failReplace,
    resetForContext,
    failRead: (candidate: ReadAttempt, scope: JobRequestScope | undefined, message: string) => {
      if (owns(candidate, scope)) {
        state.publish({ ...state.read(), view: { ...candidate, status: "error", message, messagePlacement: "inline" } });
      }
    },
    completeReplace: (candidate: JobUploadSetReplacement, scope: JobRequestScope | undefined, refs: JobUploadSet) => {
      if (owns(candidate, scope)) {
        state.publish({ view: { status: "ready", scope: candidate.scope, uploadRefs: reconcileResourceValue(candidate.observedUploadRefs ?? candidate.uploadRefs, refs) }, recovery: null });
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
