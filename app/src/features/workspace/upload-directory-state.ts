/** Carries one Project’s metadata observation and continuation lineage without owning Job membership. */
import type { UploadPage } from "../../api/upload-list";
import type { UploadListCursor } from "../../api/upload-contract";
import type { UploadRef } from "../../api/upload-metadata";
import { sameProjectRequestScope, type ProjectRequestScope } from "./project-request-scope";
import { pageTarget, type ReadTarget } from "./page-target";

type Directory = Readonly<{
  scope: ProjectRequestScope;
  page: UploadPage;
  consumedCursors: readonly UploadListCursor[];
  removed?: readonly UploadRef[];
}>;
export type UploadDirectoryState =
  | { status: "idle" }
  | (Directory & { status: "success" })
  | (Directory & { status: "error"; message: string })
  | (Directory & { status: "running"; cursor: UploadListCursor | undefined });
export type UploadReadTarget = ReadTarget<ProjectRequestScope, UploadListCursor>;
export function uploadDirectoryPageTarget(state: UploadDirectoryState) {
  return state.status === "idle" ? undefined
    : pageTarget(state.scope, state.page.nextCursor, state.consumedCursors);
}

export function uploadDirectoryItemsForScope(state: UploadDirectoryState, scope: ProjectRequestScope | undefined) {
  return state.status !== "idle" && scope !== undefined && sameProjectRequestScope(state.scope, scope)
    ? state.page.uploads : [];
}
