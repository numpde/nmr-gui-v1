import type { ImportedSigningCredential } from "../../auth/client-signing-credential";
import {
  requirePrincipalRef,
  type PrincipalRef
} from "../../api/principal-ref";
import {
  createPublishedStateController,
  type PublishedStateController
} from "../../ui/published-state-controller";
import {
  cancelCredentialImportWorkflow,
  completeCredentialImport,
  credentialImportDraftForSubmission,
  editCredentialImportDraft,
  failCredentialImport,
  openCredentialImport,
  rejectCredentialImportDraft,
  startCredentialImport,
  type CredentialImportWorkflow
} from "./credential-import-workflow";
import {
  credentialRequestScope,
  type CredentialRequestScope
} from "./credential-request-scope";

export type AdmittedSigningCredential = Readonly<
  Omit<ImportedSigningCredential, "principalRef"> & {
    principalRef: PrincipalRef;
  }
>;

export type CredentialSessionState = Readonly<{
  credential: AdmittedSigningCredential | null;
  revision: number;
  importWorkflow: CredentialImportWorkflow;
}>;

export type CredentialImportAttempt = Readonly<{
  kind: "credential-import";
}>;

export type CredentialSessionChangeReason =
  | "manual-import"
  | "browser-restore"
  | "browser-selection"
  | "forget";

export type CredentialSessionChange = Readonly<{
  reason: CredentialSessionChangeReason;
  previousCredential: AdmittedSigningCredential | null;
  credential: AdmittedSigningCredential | null;
  revision: number;
}>;

type PublicStateController = Pick<
  PublishedStateController<CredentialSessionState>,
  "read" | "subscribe"
>;

export type CredentialSessionController = PublicStateController & Readonly<{
  openImport: () => CredentialImportWorkflow | undefined;
  cancelImport: () => CredentialImportWorkflow | undefined;
  editImportDraft: (draft: string) => CredentialImportWorkflow | undefined;
  rejectOpenImport: (message: string) => CredentialImportWorkflow | undefined;
  beginImport: (draft: string) => CredentialImportAttempt | undefined;
  ownsImport: (attempt: CredentialImportAttempt) => boolean;
  replaceImportDraft: (
    attempt: CredentialImportAttempt,
    draft: string
  ) => CredentialImportWorkflow | undefined;
  rejectImport: (
    attempt: CredentialImportAttempt,
    message: string
  ) => CredentialImportWorkflow | undefined;
  failImport: (
    attempt: CredentialImportAttempt,
    message: string
  ) => CredentialImportWorkflow | undefined;
  completeImport: (
    attempt: CredentialImportAttempt,
    imported: ImportedSigningCredential,
    reuseIdenticalCredential?: boolean
  ) => CredentialSessionChange | undefined;
  abandonActiveImport: () => void;
  installRestoredCredential: (
    imported: ImportedSigningCredential
  ) => CredentialSessionChange | undefined;
  selectRememberedCredential: (
    imported: ImportedSigningCredential
  ) => CredentialSessionChange | undefined;
  forgetCredential: (
    candidate: AdmittedSigningCredential
  ) => CredentialSessionChange | undefined;
  requestScope: (apiOrigin: string) => CredentialRequestScope | undefined;
  draftForSubmission: () => string | undefined;
}>;

const initialState: CredentialSessionState = Object.freeze({
  credential: null,
  revision: 0,
  importWorkflow: openCredentialImport()
});

function admitSigningCredential(
  imported: ImportedSigningCredential
): AdmittedSigningCredential {
  return Object.freeze({
    ...imported,
    principalRef: requirePrincipalRef(
      "Imported signing credential principal reference",
      imported.principalRef
    )
  });
}

function sessionChange(
  reason: CredentialSessionChangeReason,
  previousCredential: AdmittedSigningCredential | null,
  credential: AdmittedSigningCredential | null,
  revision: number
): CredentialSessionChange {
  return Object.freeze({
    reason,
    previousCredential,
    credential,
    revision
  });
}

function requireCredentialSessionRevision(current: number): void {
  if (!Number.isSafeInteger(current) || current < 0) {
    throw new Error(
      "Credential-session revision must be a non-negative safe integer."
    );
  }
}

function nextCredentialSessionRevision(current: number): number {
  requireCredentialSessionRevision(current);
  if (current === Number.MAX_SAFE_INTEGER) {
    throw new Error("Credential-session revision is exhausted.");
  }
  return current + 1;
}

export function credentialSessionRequestScope(
  state: CredentialSessionState,
  apiOrigin: string
): CredentialRequestScope | undefined {
  return credentialRequestScope(
    apiOrigin,
    state.revision,
    state.credential?.principalRef
  );
}

export function createCredentialSessionController(
  initial: CredentialSessionState = initialState
): CredentialSessionController {
  requireCredentialSessionRevision(initial.revision);
  const state = createPublishedStateController(initial);
  let activeImportAttempt: CredentialImportAttempt | undefined;

  const publishWorkflow = (workflow: CredentialImportWorkflow) => {
    state.publish(Object.freeze({ ...state.read(), importWorkflow: workflow }));
    return workflow;
  };

  const openImport = () => {
    if (state.read().importWorkflow.status !== "closed") return undefined;
    return publishWorkflow(openCredentialImport());
  };

  const cancelImport = () => {
    const current = state.read();
    activeImportAttempt = undefined;
    if (current.importWorkflow.status === "closed") return undefined;
    return publishWorkflow(cancelCredentialImportWorkflow(
      current.credential !== null
    ));
  };

  const editImportDraft = (draft: string) => {
    const current = state.read().importWorkflow;
    return current.status === "editing"
      ? publishWorkflow(editCredentialImportDraft(current, draft))
      : undefined;
  };

  const rejectOpenImport = (message: string) => {
    const current = state.read().importWorkflow;
    if (current.status === "closed") return undefined;
    activeImportAttempt = undefined;
    return publishWorkflow(rejectCredentialImportDraft(current, message));
  };

  const beginImport = (draft: string) => {
    const current = state.read().importWorkflow;
    if (current.status === "closed") return undefined;
    const attempt = Object.freeze({
      kind: "credential-import" as const
    });
    activeImportAttempt = attempt;
    publishWorkflow(startCredentialImport(current, draft));
    return attempt;
  };

  const ownsImport = (attempt: CredentialImportAttempt) =>
    activeImportAttempt === attempt &&
    state.read().importWorkflow.status === "importing";

  const replaceImportDraft = (
    attempt: CredentialImportAttempt,
    draft: string
  ) => {
    const current = state.read().importWorkflow;
    return activeImportAttempt === attempt && current.status === "importing"
      ? publishWorkflow(startCredentialImport(current, draft))
      : undefined;
  };

  const rejectImport = (
    attempt: CredentialImportAttempt,
    message: string
  ) => {
    const current = state.read().importWorkflow;
    if (activeImportAttempt !== attempt || current.status !== "importing") {
      return undefined;
    }
    activeImportAttempt = undefined;
    return publishWorkflow(rejectCredentialImportDraft(current, message));
  };

  const failImport = (
    attempt: CredentialImportAttempt,
    message: string
  ) => {
    const current = state.read().importWorkflow;
    if (activeImportAttempt !== attempt || current.status !== "importing") {
      return undefined;
    }
    activeImportAttempt = undefined;
    return publishWorkflow(failCredentialImport(current, message));
  };

  const completeImport = (
    attempt: CredentialImportAttempt,
    imported: ImportedSigningCredential,
    reuseIdenticalCredential = false
  ) => {
    const current = state.read();
    if (
      activeImportAttempt !== attempt ||
      current.importWorkflow.status !== "importing"
    ) return undefined;
    const sameCredential = reuseIdenticalCredential && current.credential?.credentialId === imported.credentialId &&
      current.credential.publicKeyFingerprint === imported.publicKeyFingerprint;
    const credential = sameCredential ? current.credential! : admitSigningCredential(imported);
    const revision = sameCredential
      ? current.revision
      : nextCredentialSessionRevision(current.revision);
    const change = sessionChange(
      "manual-import",
      current.credential,
      credential,
      revision
    );
    activeImportAttempt = undefined;
    state.publish(Object.freeze({
      credential,
      revision,
      importWorkflow: completeCredentialImport(current.importWorkflow)
    }));
    return change;
  };

  const abandonActiveImport = () => {
    activeImportAttempt = undefined;
  };

  const installRestoredCredential = (imported: ImportedSigningCredential) => {
    const current = state.read();
    if (
      current.credential !== null ||
      activeImportAttempt !== undefined ||
      current.importWorkflow.status !== "editing" ||
      current.importWorkflow.draft !== "" ||
      current.importWorkflow.error !== undefined
    ) {
      return undefined;
    }
    const credential = admitSigningCredential(imported);
    const revision = nextCredentialSessionRevision(current.revision);
    const change = sessionChange(
      "browser-restore",
      null,
      credential,
      revision
    );
    state.publish(Object.freeze({
      credential,
      revision,
      importWorkflow: { status: "closed" as const }
    }));
    return change;
  };

  const selectRememberedCredential = (imported: ImportedSigningCredential) => {
    const current = state.read();
    if (
      activeImportAttempt !== undefined ||
      current.importWorkflow.status === "importing"
    ) return undefined;
    const credential = admitSigningCredential(imported);
    if (
      current.credential?.credentialId === credential.credentialId &&
      current.credential.publicKeyFingerprint === credential.publicKeyFingerprint
    ) return undefined;
    const revision = nextCredentialSessionRevision(current.revision);
    const change = sessionChange(
      "browser-selection",
      current.credential,
      credential,
      revision
    );
    state.publish(Object.freeze({
      credential,
      revision,
      importWorkflow: { status: "closed" as const }
    }));
    return change;
  };

  const forgetCredential = (candidate: AdmittedSigningCredential) => {
    const current = state.read();
    if (current.credential !== candidate) return undefined;
    const revision = nextCredentialSessionRevision(current.revision);
    const change = sessionChange(
      "forget",
      candidate,
      null,
      revision
    );
    activeImportAttempt = undefined;
    state.publish(Object.freeze({
      credential: null,
      revision,
      importWorkflow: openCredentialImport()
    }));
    return change;
  };

  const requestScope = (apiOrigin: string) =>
    credentialSessionRequestScope(state.read(), apiOrigin);
  const draftForSubmission = () => credentialImportDraftForSubmission(
    state.read().importWorkflow
  );

  return Object.freeze({
    read: state.read,
    subscribe: state.subscribe,
    openImport,
    cancelImport,
    editImportDraft,
    rejectOpenImport,
    beginImport,
    ownsImport,
    replaceImportDraft,
    rejectImport,
    failImport,
    completeImport,
    abandonActiveImport,
    installRestoredCredential,
    selectRememberedCredential,
    forgetCredential,
    requestScope,
    draftForSubmission
  });
}
