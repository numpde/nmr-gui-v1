import type { ProjectRef } from "../../api/project-ref";
import {
  sameCredentialRequestScope,
  type CredentialRequestScope
} from "./credential-request-scope";

export type ProjectRequestScope = Readonly<CredentialRequestScope & {
  projectRef: ProjectRef;
}>;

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
    selection.selection !== null &&
    sameCredentialRequestScope(credentialScope, selection.scope)
      ? Object.freeze({ ...credentialScope, projectRef: selection.selection })
      : undefined;
}
