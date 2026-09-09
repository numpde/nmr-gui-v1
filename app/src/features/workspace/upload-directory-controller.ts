import { uploadDirectoryPageTarget, type UploadDirectoryState, type UploadReadTarget } from "./upload-directory-state";
import type { UploadPage } from "../../api/upload-list";
import { createPublishedStateController } from "../../ui/published-state-controller";
import { advanceCursorHistory, admitReadTarget } from "./page-target";
import { sameProjectRequestScope, type ProjectRequestScope } from "./project-request-scope";
import type { DiscoveryAttemptFailure } from "./discovery-failure";

type Attempt = Extract<UploadDirectoryState, { status: "running" }>;

export function createUploadDirectoryController() {
  const state = createPublishedStateController<UploadDirectoryState>({ status: "idle" });
  function beginRead(scope: ProjectRequestScope, candidate: UploadReadTarget): Attempt | undefined {
    const current = state.read();
    const sameScope = current.status !== "idle" && sameProjectRequestScope(current.scope, scope);
    const target = admitReadTarget(uploadDirectoryPageTarget(current), scope, candidate,
      sameScope && current.status === "running", sameProjectRequestScope);
    if (target === undefined) return undefined;
    const continuation = target.kind === "continuation";
    const retained = sameScope ? current.page : { uploads: [], nextCursor: null };
    if (continuation && retained.nextCursor === null) return undefined;
    const attempt: Attempt = {
      status: "running", scope,
      page: continuation ? retained : { uploads: [], nextCursor: null },
      consumedCursors: continuation && sameScope ? current.consumedCursors : [],
      cursor: target.kind === "continuation" ? target.cursor : undefined
    };
    state.publish(attempt);
    return attempt;
  }
  function ownsRead(attempt: Attempt, scope: ProjectRequestScope | undefined): boolean {
    return state.read() === attempt && scope !== undefined && sameProjectRequestScope(attempt.scope, scope);
  }
  function completeRead(attempt: Attempt, scope: ProjectRequestScope | undefined,
    result: { status: "success"; response: UploadPage } | DiscoveryAttemptFailure): void {
    if (!ownsRead(attempt, scope)) return;
    if (result.status !== "success") {
      state.publish({ ...attempt, status: "error", message: "message" in result ? result.message : result.title });
      return;
    }
    const consumedCursors = advanceCursorHistory(attempt.consumedCursors, attempt.cursor, result.response.nextCursor);
    const uploads = [...attempt.page.uploads, ...result.response.uploads];
    if (consumedCursors === undefined || new Set(uploads.map((item) => item.uploadRef)).size !== uploads.length) {
      state.publish({ ...attempt, status: "error", message: "The service repeated an Upload or page. Refresh Uploads to start again." });
      return;
    }
    state.publish({ status: "success", scope: attempt.scope, consumedCursors,
      page: { uploads, nextCursor: result.response.nextCursor } });
  }
  return {
    read: state.read, subscribe: state.subscribe, beginRead, ownsRead, completeRead,
    reset: () => state.publish({ status: "idle" })
  };
}
export type UploadDirectoryController = ReturnType<typeof createUploadDirectoryController>;
