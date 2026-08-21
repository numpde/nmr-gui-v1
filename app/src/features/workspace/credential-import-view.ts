/** DOM capabilities required by credential-import consequences. */
export type CredentialImportFocusTarget = "paste" | "replace";

export type CredentialImportViewHandle = Readonly<{
  resetFileInput: () => void;
  requestFocus: (target: CredentialImportFocusTarget) => void;
}>;
