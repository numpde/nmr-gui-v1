import { useEffect, useMemo, useState } from "react";

import {
  forgetRememberedCredential,
  readRememberedCredential,
  writeRememberedCredential
} from "../../auth/credential-storage";
import { createApiClient } from "../../api/client";
import type { RuntimeConfig } from "../../config/runtime-config";

type AuthDiagnosticProps = {
  runtimeConfig: RuntimeConfig;
};

export function AuthDiagnostic({ runtimeConfig }: AuthDiagnosticProps) {
  const apiClient = createApiClient(runtimeConfig);
  const rememberedCredential = useMemo(() => readRememberedCredential(), []);
  const [keyId, setKeyId] = useState(rememberedCredential.keyId);
  const [privateSeedHex, setPrivateSeedHex] = useState(
    rememberedCredential.privateSeedHex
  );
  const [rememberCredential, setRememberCredential] = useState(true);
  const [seedRevealed, setSeedRevealed] = useState(false);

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
          <strong>Unavailable</strong>
        </li>
        <li>
          <span>API probe</span>
          <strong>{apiClient.origin}</strong>
        </li>
      </ul>
    </section>
  );
}
