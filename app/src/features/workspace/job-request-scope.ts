import type { JobRef } from "../../api/job-ref";
import {
  selectionTarget,
  type SelectionTarget
} from "./selection-target";
import {
  sameProjectRequestScope,
  type ProjectRequestScope
} from "./project-request-scope";

export type JobRequestScope = Readonly<ProjectRequestScope & {
  jobRef: JobRef;
}>;
export type JobSelectionTarget = SelectionTarget<ProjectRequestScope, JobRef>;

export function jobSelectionTarget(
  scope: ProjectRequestScope,
  selection: JobRef
): JobSelectionTarget {
  return selectionTarget(scope, selection);
}

export function jobRequestScope(
  projectScope: ProjectRequestScope,
  jobRef: JobRef
): JobRequestScope {
  return Object.freeze({
    apiOrigin: projectScope.apiOrigin,
    credentialRevision: projectScope.credentialRevision,
    principalRef: projectScope.principalRef,
    projectRef: projectScope.projectRef,
    jobRef
  });
}

export function admittedJobRequestScope(
  projectScope: ProjectRequestScope | undefined,
  selection: JobSelectionTarget | undefined
): JobRequestScope | undefined {
  return projectScope !== undefined &&
    selection !== undefined &&
    sameProjectRequestScope(projectScope, selection.scope)
      ? jobRequestScope(projectScope, selection.selection)
      : undefined;
}

export function sameJobRequestScope(
  left: JobRequestScope,
  right: JobRequestScope
): boolean {
  return sameProjectRequestScope(left, right) && left.jobRef === right.jobRef;
}

export function sameJobSelectionTarget(
  left: JobSelectionTarget,
  right: JobSelectionTarget
): boolean {
  return left.selection === right.selection &&
    sameProjectRequestScope(left.scope, right.scope);
}
