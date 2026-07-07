import { useEffect, useMemo, useRef, useState } from "react";

import { normalizeCredentialMetadata } from "../../auth/credential-metadata";
import {
  forgetRememberedKeyId,
  readRememberedKeyId,
  readVerboseLogging,
  writeRememberedKeyId,
  writeVerboseLogging
} from "../../auth/credential-storage";
import {
  type Ed25519Capability,
  deriveEd25519PublicKey,
  detectEd25519Capability,
  mapEd25519CapabilityToAuthState
} from "../../auth/ed25519-key";
import { parseRawPrivateSeedHex } from "../../auth/private-seed";
import { redactHeaderPreview, redactText } from "../../auth/redaction";
import {
  buildRfc9421SigningMaterial,
  signRfc9421SigningMaterial
} from "../../auth/rfc9421-signing";
import {
  buildAuthProbeUrl,
  runAuthProbe,
  type AuthProbeResult
} from "../../api/auth-probe";
import { createApiClient } from "../../api/client";
import type { RuntimeConfig } from "../../config/runtime-config";
import { verboseLog } from "../../diagnostics/verbose-log";

type AuthDiagnosticProps = {
  runtimeConfig: RuntimeConfig;
  authPreviewPorts?: Partial<AuthPreviewPorts>;
};

type AuthPreviewPorts = {
  detectCapability(): Promise<Ed25519Capability>;
  derivePublicKey: typeof deriveEd25519PublicKey;
  buildSigningMaterial: typeof buildRfc9421SigningMaterial;
  signSigningMaterial: typeof signRfc9421SigningMaterial;
  buildProbeUrl: typeof buildAuthProbeUrl;
  runProbe: typeof runAuthProbe;
};

type PreviewState =
  | { status: "idle" }
  | { status: "unsupported-browser" }
  | { status: "https-required" }
  | { status: "invalid"; message: string }
  | {
      status: "ready";
      keyId: string;
      fingerprint: string;
      signatureBase: string;
      probeUrl: string;
      headersToSign: Record<string, string>;
    };

type ProbeState =
  | { status: "idle" }
  | { status: "running" }
  | { status: "invalid"; message: string }
  | { status: "success"; httpStatus: number }
  | { status: "reached-absent-job"; httpStatus: number; title: string }
  | { status: "auth-failure"; httpStatus: number; title: string }
  | { status: "clock-skew"; httpStatus: number; title: string }
  | { status: "problem"; httpStatus: number; title: string }
  | { status: "network-error"; message: string };

type DeveloperSnapshot = {
  method: string;
  url: string;
  headers: Record<string, string>;
  responseStatus?: number;
  problemTitle?: string;
};

type SignedProbeContext = {
  credentialKeyId: string;
  privateSeed: ReturnType<typeof parseRawPrivateSeedHex>;
  signatureBase: string;
  signedRequest: Awaited<ReturnType<typeof signRfc9421SigningMaterial>>;
  redactedHeaders: Record<string, string>;
  renderSecrets: string[];
};

type ProbeSigningMaterialContext = {
  credentialKeyId: string;
  privateSeed: ReturnType<typeof parseRawPrivateSeedHex>;
  material: Awaited<ReturnType<typeof buildRfc9421SigningMaterial>>;
  renderSecrets: string[];
};

export function AuthDiagnostic({
  runtimeConfig,
  authPreviewPorts
}: AuthDiagnosticProps) {
  const apiClient = useMemo(
    () => createApiClient(runtimeConfig),
    [runtimeConfig.nmrApiOrigin]
  );
  const rememberedKeyId = useMemo(() => readRememberedKeyId(), []);
  const [keyId, setKeyId] = useState(rememberedKeyId);
  const [privateSeedHex, setPrivateSeedHex] = useState("");
  const [rememberKeyId, setRememberKeyId] = useState(true);
  const [seedRevealed, setSeedRevealed] = useState(false);
  const [preview, setPreview] = useState<PreviewState>({ status: "idle" });
  const [probe, setProbe] = useState<ProbeState>({ status: "idle" });
  const [developerSnapshot, setDeveloperSnapshot] =
    useState<DeveloperSnapshot | null>(null);
  const [verboseLogging, setVerboseLogging] = useState(readVerboseLogging);
  const verboseLoggingRef = useRef(verboseLogging);
  const probeGeneration = useRef(0);
  const [capability, setCapability] = useState<Ed25519Capability | null>(null);
  const ports = useMemo<AuthPreviewPorts>(
    () => ({
      detectCapability: authPreviewPorts?.detectCapability ?? detectEd25519Capability,
      derivePublicKey: authPreviewPorts?.derivePublicKey ?? deriveEd25519PublicKey,
      buildSigningMaterial:
        authPreviewPorts?.buildSigningMaterial ?? buildRfc9421SigningMaterial,
      signSigningMaterial:
        authPreviewPorts?.signSigningMaterial ?? signRfc9421SigningMaterial,
      buildProbeUrl: authPreviewPorts?.buildProbeUrl ?? buildAuthProbeUrl,
      runProbe: authPreviewPorts?.runProbe ?? runAuthProbe
    }),
    [authPreviewPorts]
  );

  useEffect(() => {
    let cancelled = false;

    async function refreshCapability() {
      const detected = await ports.detectCapability();
      if (!cancelled) {
        setCapability(detected);
      }
    }

    void refreshCapability();
    return () => {
      cancelled = true;
    };
  }, [ports]);

  useEffect(() => {
    verboseLoggingRef.current = verboseLogging;
    writeVerboseLogging(verboseLogging);
  }, [verboseLogging]);

  useEffect(() => {
    probeGeneration.current += 1;
    setProbe({ status: "idle" });
    setDeveloperSnapshot(null);
  }, [apiClient.origin, keyId, privateSeedHex, rememberKeyId]);

  function forgetCredential() {
    forgetRememberedKeyId();
    setKeyId("");
    setPrivateSeedHex("");
    setSeedRevealed(false);
  }

  function updateCredentialDraft(nextCredential: {
    keyId?: string;
    privateSeedHex?: string;
  }) {
    // Persisted key ids are only a convenience hint. Any edit makes the stored
    // hint stale, and raw seeds remain session-only.
    forgetRememberedKeyId();
    if (nextCredential.keyId !== undefined) {
      setKeyId(nextCredential.keyId);
    }
    if (nextCredential.privateSeedHex !== undefined) {
      setPrivateSeedHex(nextCredential.privateSeedHex);
    }
  }

  useEffect(() => {
    let cancelled = false;

    async function refreshPreview() {
      if (keyId === "" || privateSeedHex === "") {
        setPreview({ status: "idle" });
        return;
      }
      if (!/^[0-9a-fA-F]{64}$/.test(privateSeedHex.trim())) {
        setPreview({
          status: "invalid",
          message: "Raw private seed must be 32 bytes encoded as hex."
        });
        return;
      }
      if (apiClient.origin.startsWith("http://")) {
        setPreview({ status: "https-required" });
        return;
      }

      if (capability === null) {
        setPreview({ status: "idle" });
        return;
      }
      if (mapEd25519CapabilityToAuthState(capability) === "unsupported-browser") {
        setPreview({ status: "unsupported-browser" });
        return;
      }

      try {
        const privateSeed = parseRawPrivateSeedHex(privateSeedHex);
        const publicKey = await ports.derivePublicKey(privateSeed);
        const signingMaterial = await buildProbeSigningMaterial({
          apiClient,
          keyId,
          privateSeed,
          ports
        });
        if (cancelled) {
          return;
        }
        setPreview({
          status: "ready",
          keyId: signingMaterial.credentialKeyId,
          fingerprint: publicKey.spkiSha256Base64Url,
          signatureBase: signingMaterial.material.signatureBase,
          probeUrl: signingMaterial.material.url,
          headersToSign: redactHeaderPreview(
            signingMaterial.material.headers,
            signingMaterial.renderSecrets
          )
        });
      } catch (error) {
        if (!cancelled) {
          setPreview({
            status: "invalid",
            message: error instanceof Error ? error.message : "Credential is invalid."
          });
        }
      }
    }

    void refreshPreview();
    return () => {
      cancelled = true;
    };
  }, [apiClient, capability, keyId, privateSeedHex, ports]);

  async function runProbeFromCurrentCredential() {
    if (preview.status !== "ready") {
      setProbe({
        status: "invalid",
        message: "Enter a valid HTTPS signing credential before running the probe."
      });
      return;
    }

    setProbe({ status: "running" });
    const currentProbeGeneration = probeGeneration.current;
    try {
      const signedProbe = await buildSignedProbeContext({
        apiClient,
        keyId,
        privateSeedHex,
        ports
      });
      if (probeGeneration.current !== currentProbeGeneration) {
        return;
      }
      if (rememberKeyId) {
        writeRememberedKeyId(signedProbe.credentialKeyId);
      } else {
        forgetRememberedKeyId();
      }
      setDeveloperSnapshot({
        method: signedProbe.signedRequest.method,
        url: signedProbe.signedRequest.url,
        headers: signedProbe.redactedHeaders
      });

      const result = await ports.runProbe({
        method: "GET",
        url: signedProbe.signedRequest.url,
        headers: signedProbe.signedRequest.headers
      });
      if (probeGeneration.current !== currentProbeGeneration) {
        return;
      }
      const nextProbe = probeStateFromResult(result, signedProbe.renderSecrets);
      setProbe(nextProbe);
      setDeveloperSnapshot({
        method: signedProbe.signedRequest.method,
        url: signedProbe.signedRequest.url,
        headers: signedProbe.redactedHeaders,
        ...developerSnapshotFromResult(result, signedProbe.renderSecrets)
      });
      verboseLog({
        enabled: verboseLoggingRef.current,
        label: "auth-probe",
        headers: signedProbe.signedRequest.headers,
        status: "httpStatus" in result ? result.httpStatus : result.status
      });
    } catch (error) {
      if (probeGeneration.current !== currentProbeGeneration) {
        return;
      }
      setProbe({
        status: "invalid",
        message: error instanceof Error ? error.message : "Probe could not be signed."
      });
    }
  }

  return (
    <section className="diagnostic-panel" aria-labelledby="app-title">
      <div className="diagnostic-main">
        <div>
          <p className="eyebrow">NMR API v1</p>
          <h1 id="app-title">Auth diagnostic</h1>
        </div>
        <form
          className="credential-form"
          aria-label="Credential"
          onSubmit={(event) => event.preventDefault()}
        >
          <div className="field">
            <label htmlFor="credential-key-id">Credential key id</label>
            <input
              id="credential-key-id"
              autoComplete="username"
              value={keyId}
              onChange={(event) =>
                updateCredentialDraft({ keyId: event.currentTarget.value })
              }
            />
          </div>
          <div className="field">
            <label htmlFor="raw-private-seed">Raw private seed</label>
            <div className="password-row">
              <input
                id="raw-private-seed"
                autoComplete="current-password"
                type={seedRevealed ? "text" : "password"}
                value={privateSeedHex}
                onChange={(event) =>
                  updateCredentialDraft({
                    privateSeedHex: event.currentTarget.value
                  })
                }
              />
              <button
                type="button"
                className="secondary-button"
                aria-pressed={seedRevealed}
                onClick={() => setSeedRevealed((current) => !current)}
              >
                {seedRevealed ? "Hide" : "Reveal"}
              </button>
            </div>
          </div>
          <div className="credential-actions">
            <label className="checkbox-field">
              <input
                type="checkbox"
                checked={rememberKeyId}
                onChange={(event) => {
                  const checked = event.currentTarget.checked;
                  setRememberKeyId(checked);
                  if (!checked) {
                    forgetRememberedKeyId();
                  }
                }}
              />
              <span>Remember key id in this browser</span>
            </label>
            <button
              type="button"
              className="secondary-button"
              onClick={forgetCredential}
            >
              Forget saved key id
            </button>
          </div>
        </form>
      </div>
      <ul className="state-list" aria-label="Workflow state">
        <li>
          <span>Credential</span>
          <strong>{keyId === "" ? "Not loaded" : "Entered"}</strong>
        </li>
        <li>
          <span>Signing preview</span>
          <strong>{preview.status === "ready" ? "Ready" : "Unavailable"}</strong>
        </li>
        <li>
          <span>API probe</span>
          <strong>{apiProbeSummary(probe, apiClient.origin)}</strong>
        </li>
      </ul>
      <PreviewPanel
        preview={preview}
        probe={probe}
        verboseLogging={verboseLogging}
        developerSnapshot={developerSnapshot}
        onRunProbe={runProbeFromCurrentCredential}
        onVerboseLoggingChange={setVerboseLogging}
      />
    </section>
  );
}

function PreviewPanel({
  preview,
  probe,
  verboseLogging,
  developerSnapshot,
  onRunProbe,
  onVerboseLoggingChange
}: {
  preview: PreviewState;
  probe: ProbeState;
  verboseLogging: boolean;
  developerSnapshot: DeveloperSnapshot | null;
  onRunProbe: () => void;
  onVerboseLoggingChange: (enabled: boolean) => void;
}) {
  if (preview.status === "idle") {
    return null;
  }

  if (preview.status === "unsupported-browser") {
    return (
      <section className="preview-panel" aria-label="Signing preview">
        <h2>Signing preview</h2>
        <p>Native Web Crypto Ed25519 is unavailable.</p>
      </section>
    );
  }

  if (preview.status === "https-required") {
    return (
      <section className="preview-panel" aria-label="Signing preview">
        <h2>Signing preview</h2>
        <p>Signed requests require an HTTPS API origin.</p>
      </section>
    );
  }

  if (preview.status === "invalid") {
    return (
      <section className="preview-panel" aria-label="Signing preview">
        <h2>Signing preview</h2>
        <p>{preview.message}</p>
      </section>
    );
  }

  return (
    <section className="preview-panel" aria-label="Signing preview">
      <h2>Signing preview</h2>
      <dl className="preview-facts">
        <div>
          <dt>Key id</dt>
          <dd>{preview.keyId}</dd>
        </div>
        <div>
          <dt>Public key fingerprint</dt>
          <dd>{preview.fingerprint}</dd>
        </div>
        <div>
          <dt>Probe URL</dt>
          <dd>{preview.probeUrl}</dd>
        </div>
      </dl>
      <label className="preview-block">
        <span>Signature base</span>
        <textarea readOnly value={preview.signatureBase} />
      </label>
      <label className="preview-block">
        <span>Headers to sign</span>
        <textarea
          readOnly
          value={JSON.stringify(preview.headersToSign, null, 2)}
        />
      </label>
      <div className="probe-actions">
        <button
          type="button"
          className="primary-button"
          onClick={onRunProbe}
          disabled={probe.status === "running"}
        >
          {probe.status === "running" ? "Running probe" : "Run signed probe"}
        </button>
        <span>{probeMessage(probe)}</span>
      </div>
      <section className="developer-panel" aria-label="Developer details">
        <div className="developer-panel-header">
          <h3>Developer details</h3>
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={verboseLogging}
              onChange={(event) => onVerboseLoggingChange(event.currentTarget.checked)}
            />
            <span>Verbose console logging</span>
          </label>
        </div>
        <textarea
          readOnly
          aria-label="Request and response details"
          value={developerSnapshotText(developerSnapshot)}
        />
      </section>
    </section>
  );
}

async function buildSignedProbeContext({
  apiClient,
  keyId,
  privateSeed: maybePrivateSeed,
  privateSeedHex,
  ports
}: {
  apiClient: ReturnType<typeof createApiClient>;
  keyId: string;
  privateSeed?: ReturnType<typeof parseRawPrivateSeedHex>;
  privateSeedHex: string;
  ports: AuthPreviewPorts;
}): Promise<SignedProbeContext> {
  const signingMaterial = await buildProbeSigningMaterial({
    apiClient,
    keyId,
    privateSeed: maybePrivateSeed ?? parseRawPrivateSeedHex(privateSeedHex),
    ports
  });
  const signedRequest = await ports.signSigningMaterial(
    signingMaterial.privateSeed,
    signingMaterial.material
  );

  return {
    credentialKeyId: signingMaterial.credentialKeyId,
    privateSeed: signingMaterial.privateSeed,
    signatureBase: signingMaterial.material.signatureBase,
    signedRequest,
    redactedHeaders: redactHeaderPreview(signedRequest.headers),
    renderSecrets: [
      ...signingMaterial.renderSecrets,
      ...Object.values(signedRequest.headers)
    ]
  };
}

async function buildProbeSigningMaterial({
  apiClient,
  keyId,
  privateSeed,
  ports
}: {
  apiClient: ReturnType<typeof createApiClient>;
  keyId: string;
  privateSeed: ReturnType<typeof parseRawPrivateSeedHex>;
  ports: AuthPreviewPorts;
}): Promise<ProbeSigningMaterialContext> {
  const credential = normalizeCredentialMetadata(keyId);
  const material = await ports.buildSigningMaterial({
    method: "GET",
    url: ports.buildProbeUrl(apiClient),
    keyId: credential.keyId,
    privateSeed
  });

  return {
    credentialKeyId: credential.keyId,
    privateSeed,
    material,
    renderSecrets: [privateSeed.normalizedHex, credential.keyId]
  };
}

function probeStateFromResult(
  result: AuthProbeResult,
  secrets: readonly string[] = []
): ProbeState {
  if (result.status === "network-error") {
    return {
      status: "network-error",
      message: redactText(result.message, secrets)
    };
  }
  if (result.status === "success") {
    return result;
  }
  return {
    status: result.status,
    httpStatus: result.httpStatus,
    title: redactText(result.problem.title, secrets)
  };
}

function developerSnapshotFromResult(
  result: AuthProbeResult,
  secrets: readonly string[] = []
): Pick<DeveloperSnapshot, "responseStatus" | "problemTitle"> {
  if (result.status === "network-error") {
    return {
      problemTitle: redactText(result.message, secrets)
    };
  }
  if (result.status === "success") {
    return {
      responseStatus: result.httpStatus
    };
  }
  return {
    responseStatus: result.httpStatus,
    problemTitle: redactText(result.problem.title, secrets)
  };
}

function apiProbeSummary(probe: ProbeState, origin: string): string {
  if (probe.status === "idle") {
    return origin;
  }
  return probeMessage(probe);
}

function probeMessage(probe: ProbeState): string {
  switch (probe.status) {
    case "idle":
      return "Not run";
    case "running":
      return "Running";
    case "invalid":
      return probe.message;
    case "success":
      return `Success (${probe.httpStatus})`;
    case "reached-absent-job":
      return `Signed route reached (${probe.httpStatus})`;
    case "auth-failure":
      return `Auth failure (${probe.httpStatus}): ${probe.title}`;
    case "clock-skew":
      return `Likely clock skew (${probe.httpStatus}): ${probe.title}`;
    case "problem":
      return `Problem (${probe.httpStatus}): ${probe.title}`;
    case "network-error":
      return `Network error: ${probe.message}`;
  }
}

function developerSnapshotText(snapshot: DeveloperSnapshot | null): string {
  if (snapshot === null) {
    return "No probe has run.";
  }
  return JSON.stringify(snapshot, null, 2);
}
