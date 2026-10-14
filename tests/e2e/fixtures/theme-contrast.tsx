import { createRoot } from "react-dom/client";
import { parseCanonicalBase64 } from "/src/protocol/canonical-base64";
import { providerIdentityColor } from "/src/ui/identity-color";

export async function show(pageKind) {
  if (pageKind === "workspace") {
    const fixture = await import("./member-navigation");
    fixture.show();
    const { ArmedDestructiveAction } = await import("/src/ui/ArmedDestructiveAction");
    const { PreferenceControlDock } = await import("/src/ui/PreferenceControlDock");
    const host = document.createElement("div");
    document.querySelector('[data-workspace-column="job-details"] .column-workspace__content').append(host);
    createRoot(host).render(<><PreferenceControlDock apiOrigin="https://api.example.test">{null}</PreferenceControlDock><ArmedDestructiveAction label="Delete fixture" confirmationLabel="Confirm fixture deletion" onConfirm={() => { throw new Error("Contrast checks must not confirm deletion"); }} /></>);
    return;
  }
  const { ResultViewer } = await import("/src/features/result-viewer/ResultViewer");
  const route = { jobRef: "job:theme", analysisResultRef: `analysis_result:sha256:${"a".repeat(64)}`, credentialRef: "credential:user:key:v1:a5de15fa1535a8525d72d9264759d8dc7aeba0d64454cd20ab0152c66294ef71" };
  const host = document.createElement("div");
  document.body.replaceChildren(host);
  createRoot(host).render(<ResultViewer route={route} runtimeConfig={{ nmrApiOrigin: "https://api.example.test" }} ports={{
    rememberedSigningCredentialStore: { read: async () => ({ credentials: [{ apiOrigin: "https://api.example.test", credential: { credentialId: route.credentialRef, principalRef: "principal:user:theme" } }] }) },
    signedRequestPreparer: { get: async () => ({}) },
    runJobRead: async () => ({ status: "success", response: {
      job: { jobRef: route.jobRef, description: "Theme fixture Job", state: "open", analysisKindRef: "nmr", createdAt: "2026-08-01T10:00:00Z", projectRef: "project:theme", submitterRef: "principal:theme", operationRef: "operation:theme", requestFingerprint: `sha256:${"b".repeat(64)}`, specificationFingerprint: `sha256:${"c".repeat(64)}` },
      specification: "Reference analysis input"
    } }),
    runJobAnalysisResultRead: async () => ({ status: "success", response: {
      jobRef: route.jobRef, analysisResultRef: route.analysisResultRef, executionAttemptRef: `execution_attempt:sha256:${"d".repeat(64)}`, providerRef: "provider:theme", resultSchemaId: "theme.result.v1", resultFingerprint: `sha256:${"e".repeat(64)}`, resultByteLength: 17, createdAt: "2026-08-01T10:00:00Z", canonicalResultBase64: parseCanonicalBase64(btoa('{"value":"hello"}'))
    } })
  }} />);
}

// Sample identity hues through the production color generator.
export function identityStyles() {
  return Array.from({ length: 36 }, (_, key) => providerIdentityColor("provider:theme", key * 10));
}
