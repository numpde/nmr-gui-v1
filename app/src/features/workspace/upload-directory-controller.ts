import { reconcileResourceRecords, type ResourceRevalidation } from "./resource-revalidation";
import type { UploadListCursor } from "../../api/upload-contract";
import type { UploadMetadata, UploadRef } from "../../api/upload-metadata";
/** Owns accepted Upload pages and cursor lineage, rejecting detached controls and stale settlements. */
import { uploadDirectoryPageTarget, type UploadDirectoryState, type UploadReadTarget } from "./upload-directory-state";
import type { UploadPage } from "../../api/upload-list";
import { createPublishedStateController } from "../../ui/published-state-controller";
import { advanceCursorHistory, admitReadTarget } from "./page-target";
import { sameProjectRequestScope, type ProjectRequestScope } from "./project-request-scope";
import type { DiscoveryAttemptFailure } from "./discovery-failure";

export type UploadReadAttempt = Extract<UploadDirectoryState, { status: "running" }>;

/** Admits user refreshes and continuations once, while a mutation may supersede the current read and its cursor lineage. */
export function createUploadDirectoryController() {
  const state = createPublishedStateController<UploadDirectoryState>({ status: "idle" });
  function beginRead(scope: ProjectRequestScope, candidate: UploadReadTarget): UploadReadAttempt | undefined {
    const current = state.read();
    const sameScope = current.status !== "idle" && sameProjectRequestScope(current.scope, scope);
    const target = admitReadTarget(uploadDirectoryPageTarget(current), scope, candidate,
      sameScope && current.status === "running", sameProjectRequestScope);
    if (target === undefined) return undefined;
    if (target.kind === "refresh") return beginFirstPageRead(scope);
    if (!sameScope || current.page.nextCursor === null) return undefined;
    const attempt: UploadReadAttempt = {
      status: "running", scope, page: current.page,
      consumedCursors: current.consumedCursors, cursor: target.cursor
    };
    state.publish(attempt);
    return attempt;
  }
  function beginFirstPageRead(scope: ProjectRequestScope, page?: UploadPage): UploadReadAttempt {
    const current = state.read();
    const accepted = current.status !== "idle" && sameProjectRequestScope(current.scope, scope) ? current : undefined;
    const attempt: UploadReadAttempt = {
      status: "running", scope, page: page ?? accepted?.page ?? { uploads: [], nextCursor: null },
      consumedCursors: accepted?.consumedCursors ?? [], cursor: undefined,
      ...(accepted?.removed === undefined ? {} : { removed: accepted.removed })
    };
    return publishReadAttempt(attempt);
  }
  function beginRefreshAfterDeletion(scope: ProjectRequestScope, uploadRef: UploadRef): UploadReadAttempt {
    const current = state.read();
    const accepted = current.status !== "idle" && sameProjectRequestScope(current.scope, scope) ? current : undefined;
    const page = accepted?.page ?? { uploads: [], nextCursor: null };
    const attempt: UploadReadAttempt = {
      status: "running", scope, page: { ...page, uploads: page.uploads.filter(upload => upload.uploadRef !== uploadRef) },
      consumedCursors: accepted?.consumedCursors ?? [], cursor: undefined,
      removed: [...new Set([...(accepted?.removed ?? []), uploadRef])]
    };
    return publishReadAttempt(attempt);
  }
  function publishReadAttempt(attempt: UploadReadAttempt): UploadReadAttempt {
    try {
      state.publish(attempt);
    } catch (cause) {
      if (state.read() === attempt) {
        const { cursor: _cursor, ...retained } = attempt;
        try {
          state.publish({ ...retained, status: "error", message: "Could not start the Uploads refresh. Refresh Uploads to try again." });
        } catch (recoveryFailure) {
          throw new AggregateError([cause, recoveryFailure], "Could not publish the Uploads refresh or its failure state.");
        }
      }
      throw cause;
    }
    return attempt;
  }
  function ownsRead(attempt: UploadReadAttempt, scope: ProjectRequestScope | undefined): boolean {
    return state.read() === attempt && scope !== undefined && sameProjectRequestScope(attempt.scope, scope);
  }
  function completeRead(attempt: UploadReadAttempt, scope: ProjectRequestScope | undefined,
    result: { status: "success"; response: UploadPage } | DiscoveryAttemptFailure,
    revalidation: ResourceRevalidation<UploadListCursor> = {}): void {
    if (!ownsRead(attempt, scope)) return;
    if (result.status !== "success") {
      state.publish({ ...attempt, status: "error", message: "message" in result ? result.message : result.title });
      return;
    }
    const consumedCursors = advanceCursorHistory(attempt.cursor === undefined ? [] : attempt.consumedCursors, attempt.cursor, result.response.nextCursor);
    const incoming = attempt.cursor === undefined ? result.response.uploads : [...attempt.page.uploads, ...result.response.uploads];
    const uploads = reconcileResourceRecords(attempt.page.uploads, incoming, item => item.uploadRef);
    if (consumedCursors === undefined || new Set(uploads.map((item) => item.uploadRef)).size !== uploads.length) {
      state.publish({ ...attempt, status: "error", message: "The service repeated an Upload or page. Refresh Uploads to start again." });
      return;
    }
    state.publish({ status: "success", scope: attempt.scope, consumedCursors: revalidation.cursorHistory ?? consumedCursors,
      page: { uploads, nextCursor: result.response.nextCursor } });
  }
  return {
    read: state.read, subscribe: state.subscribe, beginRead, ownsRead, completeRead,
    observeMetadata: (scope: ProjectRequestScope, upload: UploadMetadata): UploadReadAttempt | undefined => {
      const current = state.read();
      if (current.status === "idle" || !sameProjectRequestScope(current.scope, scope)) return;
      const previous = current.page.uploads.find(item => item.uploadRef === upload.uploadRef);
      if (previous !== undefined && previous.description === upload.description &&
        previous.finalizedAt === upload.finalizedAt && previous.contentHash === upload.contentHash) return;
      const page = { ...current.page,
        uploads: current.page.uploads.map(item => item === previous ? upload : item) };
      // A changed point observation supersedes an older list response, including unseen pages.
      if (current.status === "running") return beginFirstPageRead(scope, page);
      if (previous === undefined) return;
      state.publish({ ...current, page });
      return undefined;
    },
    // A mutation invalidates even an in-flight page; user refreshes still pass ordinary admission.
    beginRefreshAfterMutation: beginFirstPageRead, beginRefreshAfterDeletion,
    reset: () => state.publish({ status: "idle" })
  };
}
export type UploadDirectoryController = ReturnType<typeof createUploadDirectoryController>;
