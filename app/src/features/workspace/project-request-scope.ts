import type { ResourceRef } from "../../api/resource-ref";

export type ProjectRequestScope = Readonly<{
  apiOrigin: string;
  credentialRevision: number;
  principalRef: string;
  projectRef: ResourceRef;
}>;

export function projectRequestScope(
  apiOrigin: string,
  credentialRevision: number,
  principalRef: string | undefined,
  projectRef: ResourceRef | null
): ProjectRequestScope | undefined {
  return principalRef === undefined || projectRef === null
    ? undefined
    : { apiOrigin, credentialRevision, principalRef, projectRef };
}

export function sameProjectRequestScope(
  left: ProjectRequestScope,
  right: ProjectRequestScope
): boolean {
  return left.apiOrigin === right.apiOrigin &&
    left.credentialRevision === right.credentialRevision &&
    left.principalRef === right.principalRef &&
    left.projectRef === right.projectRef;
}
