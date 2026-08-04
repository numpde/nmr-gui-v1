import { describe, expect, it } from "vitest";

import {
  CLIENT_SIGNING_DOCUMENT_MAX_UTF8_BYTES,
  clientSigningDocumentFitsByteLimit,
  importClientSigningJson,
  type ByteBoundedClientSigningDocumentText
} from "../../../src/auth/client-signing-credential";
import type { CredentialImportRuntimeCapabilities } from "../../../src/features/workspace/credential-import-runtime";
import type { WorkspacePorts } from "../../../src/features/workspace/workspace-ports";

function compileAdmissionContract(): void {
  const raw = "raw document";

  // @ts-expect-error Raw document text has not passed byte admission.
  void importClientSigningJson(raw);

  if (clientSigningDocumentFitsByteLimit(raw)) {
    void importClientSigningJson(raw);
  }

  // @ts-expect-error Branding requires the predicate's successful narrowing.
  const admitted: ByteBoundedClientSigningDocumentText = raw;
  void admitted;

  const runtimeCapability: CredentialImportRuntimeCapabilities["importClientSigningJson"] =
    importClientSigningJson;
  const workspaceCapability: WorkspacePorts["importClientSigningJson"] =
    importClientSigningJson;
  void runtimeCapability;
  void workspaceCapability;
}

describe("client signing document admission", () => {
  it("uses a UTF-8 byte predicate for the exact document budget", () => {
    const fixture = "x".repeat(CLIENT_SIGNING_DOCUMENT_MAX_UTF8_BYTES);

    expect(clientSigningDocumentFitsByteLimit(fixture)).toBe(true);
    expect(clientSigningDocumentFitsByteLimit(`${fixture}x`)).toBe(false);

    const multibyte = "é".repeat(CLIENT_SIGNING_DOCUMENT_MAX_UTF8_BYTES / 2);
    expect(clientSigningDocumentFitsByteLimit(multibyte)).toBe(true);
    expect(clientSigningDocumentFitsByteLimit(`${multibyte}é`)).toBe(false);
    expect(multibyte).toHaveLength(CLIENT_SIGNING_DOCUMENT_MAX_UTF8_BYTES / 2);
  });

  it("keeps the admission contract type-only", () => {
    void compileAdmissionContract;
    expect(true).toBe(true);
  });
});
