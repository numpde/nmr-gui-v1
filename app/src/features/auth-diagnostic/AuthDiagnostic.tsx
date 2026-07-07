import { useEffect, useMemo, useState } from "react";

import { normalizeCredentialMetadata } from "../../auth/credential-metadata";
import {
  forgetRememberedCredential,
  readRememberedCredential,
  writeRememberedCredential
} from "../../auth/credential-storage";
import {
  type Ed25519Capability,
  deriveEd25519PublicKey,
  detectEd25519Capability,
  mapEd25519CapabilityToAuthState
} from "../../auth/ed25519-key";
import { parseRawPrivateSeedHex } from "../../auth/private-seed";
import { redactHeaderPreview } from "../../auth/redaction";
import {
  buildRfc9421SigningMaterial,
  signRfc9421SigningMaterial
} from "../../auth/rfc9421-signing";
import { createApiClient } from "../../api/client";
import type { RuntimeConfig } from "../../config/runtime-config";

type AuthDiagnosticProps = {
  runtimeConfig: RuntimeConfig;
  authPreviewPorts?: Partial<AuthPreviewPorts>;
};

type AuthPreviewPorts = {
  detectCapability(): Promise<Ed25519Capability>;
  derivePublicKey: typeof deriveEd25519PublicKey;
  buildSigningMaterial: typeof buildRfc9421SigningMaterial;
  signSigningMaterial: typeof signRfc9421SigningMaterial;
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
      redactedHeaders: Record<string, string>;
    };

export function AuthDiagnostic({
  runtimeConfig,
  authPreviewPorts
}: AuthDiagnosticProps) {
  const apiClient = useMemo(
    () => createApiClient(runtimeConfig),
    [runtimeConfig.nmrApiOrigin]
  );
  const rememberedCredential = useMemo(() => readRememberedCredential(), []);
  const [keyId, setKeyId] = useState(rememberedCredential.keyId);
  const [privateSeedHex, setPrivateSeedHex] = useState(
    rememberedCredential.privateSeedHex
  );
  const [rememberCredential, setRememberCredential] = useState(true);
  const [seedRevealed, setSeedRevealed] = useState(false);
  const [preview, setPreview] = useState<PreviewState>({ status: "idle" });
  const [capability, setCapability] = useState<Ed25519Capability | null>(null);
  const ports = useMemo<AuthPreviewPorts>(
    () => ({
      detectCapability: authPreviewPorts?.detectCapability ?? detectEd25519Capability,
      derivePublicKey: authPreviewPorts?.derivePublicKey ?? deriveEd25519PublicKey,
      buildSigningMaterial:
        authPreviewPorts?.buildSigningMaterial ?? buildRfc9421SigningMaterial,
      signSigningMaterial:
        authPreviewPorts?.signSigningMaterial ?? signRfc9421SigningMaterial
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
    if (!rememberCredential) {
      return;
    }
    if (keyId === "" && privateSeedHex === "") {
      forgetRememberedCredential();
      return;
    }
    writeRememberedCredential({ keyId, privateSeedHex });
  }, [keyId, privateSeedHex, rememberCredential]);

  function forgetCredential() {
    forgetRememberedCredential();
    setKeyId("");
    setPrivateSeedHex("");
    setSeedRevealed(false);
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
        const credential = normalizeCredentialMetadata(keyId);
        const privateSeed = parseRawPrivateSeedHex(privateSeedHex);
        const publicKey = await ports.derivePublicKey(privateSeed);
        const signingInput = {
          method: "GET",
          url: apiClient.url("/v1/jobs/job:preview"),
          keyId: credential.keyId,
          privateSeed
        };
        const material = await ports.buildSigningMaterial(signingInput);
        const signedRequest = await ports.signSigningMaterial(privateSeed, material);
        if (cancelled) {
          return;
        }
        setPreview({
          status: "ready",
          keyId: credential.keyId,
          fingerprint: publicKey.spkiSha256Base64Url,
          signatureBase: material.signatureBase,
          redactedHeaders: redactHeaderPreview(signedRequest.headers)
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
              onChange={(event) => setKeyId(event.currentTarget.value)}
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
                onChange={(event) => setPrivateSeedHex(event.currentTarget.value)}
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
                checked={rememberCredential}
                onChange={(event) => {
                  const checked = event.currentTarget.checked;
                  setRememberCredential(checked);
                  if (!checked) {
                    forgetRememberedCredential();
                  }
                }}
              />
              <span>Remember in this browser</span>
            </label>
            <button
              type="button"
              className="secondary-button"
              onClick={forgetCredential}
            >
              Forget saved credential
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
          <strong>{apiClient.origin}</strong>
        </li>
      </ul>
      <PreviewPanel preview={preview} />
    </section>
  );
}

function PreviewPanel({ preview }: { preview: PreviewState }) {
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
      </dl>
      <label className="preview-block">
        <span>Signature base</span>
        <textarea readOnly value={preview.signatureBase} />
      </label>
      <label className="preview-block">
        <span>Signed headers</span>
        <textarea
          readOnly
          value={JSON.stringify(preview.redactedHeaders, null, 2)}
        />
      </label>
    </section>
  );
}
