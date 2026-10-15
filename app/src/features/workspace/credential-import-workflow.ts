import { clientSigningDocumentHasExpectedShape } from "../../auth/client-signing-credential";

export function credentialImportDraftShape(draft: string): "empty" | "invalid" | "plausible" {
  if (draft.trim() === "") return "empty";
  return clientSigningDocumentHasExpectedShape(draft) ? "plausible" : "invalid";
}

export type CredentialImportWorkflow =
  | Readonly<{ status: "closed" }>
  | Readonly<{
      status: "editing";
      draft: string;
      error?: string;
    }>
  | Readonly<{
      status: "importing";
      draft: string;
    }>;

export function openCredentialImport(): CredentialImportWorkflow {
  return { status: "editing", draft: "" };
}

export function editCredentialImportDraft(
  workflow: CredentialImportWorkflow,
  draft: string
): CredentialImportWorkflow {
  if (workflow.status !== "editing") {
    throw new Error(`Cannot edit credential import while ${workflow.status}.`);
  }
  return { status: "editing", draft };
}

export function rejectCredentialImportDraft(
  workflow: CredentialImportWorkflow,
  message: string
): CredentialImportWorkflow {
  if (workflow.status === "closed") {
    throw new Error("Cannot reject a closed credential import.");
  }
  return { status: "editing", draft: "", error: message };
}

export function startCredentialImport(
  workflow: CredentialImportWorkflow,
  draft: string
): CredentialImportWorkflow {
  if (workflow.status === "closed") {
    throw new Error("Cannot start a closed credential import.");
  }
  return { status: "importing", draft };
}

export function failCredentialImport(
  workflow: CredentialImportWorkflow,
  message: string
): CredentialImportWorkflow {
  if (workflow.status !== "importing") {
    throw new Error(`Cannot fail credential import while ${workflow.status}.`);
  }
  return { status: "editing", draft: workflow.draft, error: message };
}

export function completeCredentialImport(
  workflow: CredentialImportWorkflow
): CredentialImportWorkflow {
  if (workflow.status !== "importing") {
    throw new Error(`Cannot complete credential import while ${workflow.status}.`);
  }
  return { status: "closed" };
}

export function cancelCredentialImportWorkflow(
  credentialPresent: boolean
): CredentialImportWorkflow {
  return credentialPresent ? { status: "closed" } : openCredentialImport();
}

export function credentialImportIsOpen(
  workflow: CredentialImportWorkflow
): boolean {
  return workflow.status !== "closed";
}

export function credentialImportIsRunning(
  workflow: CredentialImportWorkflow
): boolean {
  return workflow.status === "importing";
}

export function credentialImportDraftForSubmission(
  workflow: CredentialImportWorkflow
): string | undefined {
  return workflow.status === "editing" &&
      credentialImportDraftShape(workflow.draft) === "plausible"
    ? workflow.draft
    : undefined;
}
