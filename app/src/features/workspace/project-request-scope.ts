import type { ProjectRef } from "../../api/project-ref";
import {
  credentialRequestScope,
  sameCredentialRequestScope,
  type CredentialRequestScope
} from "./credential-request-scope";

export type ProjectRequestScope = Readonly<CredentialRequestScope & {
  projectRef: ProjectRef;
}>;

export function projectRequestScope(
  apiOrigin: string,
  credentialRevision: number,
  principalRef: string | undefined,
  projectRef: ProjectRef | null
): ProjectRequestScope | undefined {
  const credentialScope = credentialRequestScope(
    apiOrigin,
    credentialRevision,
    principalRef
  );
  return credentialScope === undefined || projectRef === null
    ? undefined
    : Object.freeze({ ...credentialScope, projectRef });
}

export function sameProjectRequestScope(
  left: ProjectRequestScope,
  right: ProjectRequestScope
): boolean {
  return sameCredentialRequestScope(left, right) &&
    left.projectRef === right.projectRef;
}

export function admittedProjectRequestScope(
  credentialScope: CredentialRequestScope | undefined,
  selection: Readonly<{
    scope: CredentialRequestScope;
    selection: ProjectRef | null;
  }> | undefined
): ProjectRequestScope | undefined {
  return credentialScope !== undefined &&
    selection !== undefined &&
    sameCredentialRequestScope(credentialScope, selection.scope)
      ? projectRequestScope(
          credentialScope.apiOrigin,
          credentialScope.credentialRevision,
          credentialScope.principalRef,
          selection.selection
        )
      : undefined;
}
