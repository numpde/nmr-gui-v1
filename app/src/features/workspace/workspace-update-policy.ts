import type { JobSelectionTarget } from "./job-request-scope";
import type { RefreshableResource } from "./refreshable-resource";
import type { UploadMetadata } from "../../api/upload-metadata";
import type { SelectedUploadTarget } from "./selected-upload-state";
import { sameProjectRequestScope, type ProjectRequestScope } from "./project-request-scope";

export type JobUpdateEvent = Readonly<{
  kind: "job-submitted" | "job-activated" | "job-providers-changed" | "attempts-changed";
  target: JobSelectionTarget;
}>;
type UploadDescriptionSavedEvent = Readonly<{
  kind: "upload-description-saved";
  target: SelectedUploadTarget;
  upload: UploadMetadata;
}>;
export type WorkspaceUpdateEvent = JobUpdateEvent | UploadDescriptionSavedEvent;

type UpdatePorts = Readonly<{
  readSelectedJobTarget: () => JobSelectionTarget | undefined;
  resources: Readonly<Record<"attempts" | "results", Pick<RefreshableResource, "startWatch">>>;
  readProjectScope: () => ProjectRequestScope | undefined;
  reconcileUploadDirectory: (target: SelectedUploadTarget, upload: UploadMetadata) => void;
  acceptUploadMetadata: (target: SelectedUploadTarget, upload: UploadMetadata) => void;
}>;

function watchJobResource(resource: "attempts" | "results", event: JobUpdateEvent, ports: UpdatePorts): void {
  if (ports.readSelectedJobTarget() !== event.target) return;
  ports.resources[resource].startWatch();
}
function watchAttempts(event: JobUpdateEvent, ports: UpdatePorts): void {
  watchJobResource("attempts", event, ports);
}
function watchResults(event: JobUpdateEvent, ports: UpdatePorts): void {
  watchJobResource("results", event, ports);
}
function acceptUploadDescription(event: UploadDescriptionSavedEvent, ports: UpdatePorts): void {
  const scope = ports.readProjectScope();
  if (scope === undefined || !sameProjectRequestScope(event.target.scope, scope)) return;
  const failures: unknown[] = [];
  try { ports.reconcileUploadDirectory(event.target, event.upload); }
  catch (cause) { failures.push(cause); }
  const current = ports.readProjectScope();
  if (current !== undefined && sameProjectRequestScope(event.target.scope, current)) {
    try { ports.acceptUploadMetadata(event.target, event.upload); }
    catch (cause) { failures.push(cause); }
  }
  if (failures.length === 1) throw failures[0];
  if (failures.length > 1) throw new AggregateError(failures, "Could not update both Upload views after the description was saved.");
}

/** Confirmed events choose their consequences here; resource publications have no reverse edge. */
export const WORKSPACE_UPDATE_RULES = Object.freeze({
  "job-submitted": watchAttempts,
  "job-activated": watchAttempts,
  "job-providers-changed": watchAttempts,
  "attempts-changed": watchResults,
  "upload-description-saved": acceptUploadDescription
} satisfies {
  [Kind in WorkspaceUpdateEvent["kind"]]: (event: Extract<WorkspaceUpdateEvent, { kind: Kind }>, ports: UpdatePorts) => void
});

export function applyWorkspaceUpdateEvent(event: WorkspaceUpdateEvent, ports: UpdatePorts): void {
  if (event.kind === "upload-description-saved") WORKSPACE_UPDATE_RULES[event.kind](event, ports);
  else WORKSPACE_UPDATE_RULES[event.kind](event, ports);
}
