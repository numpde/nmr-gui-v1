import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent } from "react";

import { clearLegacyCredentialStorage } from "../../auth/legacy-credential-cleanup";
import {
  ClientSigningImportError,
  importClientSigningJson,
  type ImportedSigningCredential
} from "../../auth/client-signing-credential";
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
import { encodeQueryComponent, type JsonIntegerTree } from "../../api/contract";
import {
  buildJobCreateUrl,
  buildUnsignedJobCreateBody,
  runJobCreate,
  type JobCreateResult,
  type JobCreateSuccess
} from "../../api/job-create";
import { createJobCreateOperationRef } from "../../api/job-create-operation-ref";
import {
  buildJobListUrl,
  runJobList,
  type JobListResult,
  type JobListSuccess
} from "../../api/job-list";
import type { RuntimeConfig } from "../../config/runtime-config";
import { verboseLog } from "../../diagnostics/verbose-log";
import {
  readVerboseLogging,
  writeVerboseLogging
} from "../../diagnostics/verbose-preference-storage";

const MAX_CREDENTIAL_DOCUMENT_BYTES = 64 * 1024;
const CREDENTIAL_IMPORT_TOO_LARGE_MESSAGE =
  "Client-signing credential import failed. The document is invalid or exceeds the 64 KiB limit.";

type AuthDiagnosticProps = {
  runtimeConfig: RuntimeConfig;
  authPreviewPorts?: Partial<AuthPreviewPorts>;
};

type AuthPreviewPorts = {
  importClientSigningJson: typeof importClientSigningJson;
  buildSigningMaterial: typeof buildRfc9421SigningMaterial;
  signSigningMaterial: typeof signRfc9421SigningMaterial;
  buildProbeUrl: typeof buildAuthProbeUrl;
  runProbe: typeof runAuthProbe;
  buildJobCreateUrl: typeof buildJobCreateUrl;
  buildUnsignedJobCreateBody: typeof buildUnsignedJobCreateBody;
  runJobCreate: typeof runJobCreate;
  buildJobListUrl: typeof buildJobListUrl;
  runJobList: typeof runJobList;
};

type PreviewState =
  | { status: "idle" }
  | {
      status: "loading";
      credentialRevision: number;
      apiOrigin: string;
    }
  | { status: "https-required" }
  | {
      status: "invalid";
      credentialRevision: number;
      apiOrigin: string;
      message: string;
    }
  | {
      status: "ready";
      credentialRevision: number;
      apiOrigin: string;
      credentialId: string;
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
  | { status: "reached-protected-route"; httpStatus: number; title: string }
  | { status: "reached-absent-job"; httpStatus: number; title: string }
  | { status: "auth-failure"; httpStatus: number; title: string }
  | { status: "clock-skew"; httpStatus: number; title: string }
  | { status: "problem"; httpStatus: number; title: string }
  | { status: "network-error"; message: string };

type JobListState =
  | { status: "idle" }
  | { status: "running" }
  | { status: "invalid"; message: string }
  | { status: "success"; httpStatus: number; response: JobListSuccess }
  | { status: "auth-failure"; httpStatus: number; title: string }
  | { status: "clock-skew"; httpStatus: number; title: string }
  | { status: "problem"; httpStatus: number; title: string }
  | { status: "malformed-success"; httpStatus: number; title: string }
  | { status: "network-error"; message: string };

type JobCreateState =
  | { status: "idle" }
  | { status: "running" }
  | { status: "invalid"; message: string }
  | { status: "success"; httpStatus: number; response: JobCreateSuccess }
  | { status: "auth-failure"; httpStatus: number; title: string }
  | { status: "clock-skew"; httpStatus: number; title: string }
  | { status: "problem"; httpStatus: number; title: string }
  | { status: "malformed-success"; httpStatus: number; title: string }
  | { status: "network-error"; message: string };

type JobCreateForm = {
  jobRef: string;
  operationRef: string;
  projectRef: string;
  analysisKindRef: string;
  specificationJson: string;
};

type DeveloperSnapshot = {
  owner: "probe" | "job-list" | "job-create";
  method: string;
  url: string;
  headers: Record<string, string>;
  responseStatus?: number;
  problemTitle?: string;
};

type SignedProbeContext = {
  credentialId: string;
  signatureBase: string;
  signedRequest: Awaited<ReturnType<typeof signRfc9421SigningMaterial>>;
  redactedHeaders: Record<string, string>;
  renderSecrets: string[];
};

type SignedJobListContext = {
  credentialId: string;
  signedRequest: Awaited<ReturnType<typeof signRfc9421SigningMaterial>>;
  redactedHeaders: Record<string, string>;
  renderSecrets: string[];
};

type SignedJobCreateContext = {
  credentialId: string;
  signedRequest: Awaited<ReturnType<typeof signRfc9421SigningMaterial>> & {
    method: "POST";
    body: string;
  };
  redactedHeaders: Record<string, string>;
  renderSecrets: string[];
  expectedIdentifiers: {
    jobRef: string;
    operationRef: string;
    projectRef: string;
    analysisKindRef: string;
  };
};

type SigningMaterialContext = {
  credentialId: string;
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
  const [credential, setCredential] = useState<ImportedSigningCredential | null>(null);
  const [credentialRevision, setCredentialRevision] = useState(0);
  const [importMode, setImportMode] = useState<"file" | "paste" | null>("file");
  const [pastedJson, setPastedJson] = useState("");
  const [importError, setImportError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fileReadAbortController = useRef<AbortController | null>(null);
  const pasteInputRef = useRef<HTMLTextAreaElement>(null);
  const replaceButtonRef = useRef<HTMLButtonElement>(null);
  const focusAfterImportRef = useRef<"file" | "paste" | "replace" | null>(null);
  const [preview, setPreview] = useState<PreviewState>({ status: "idle" });
  const [probe, setProbe] = useState<ProbeState>({ status: "idle" });
  const [projectRef, setProjectRef] = useState("");
  const [jobList, setJobList] = useState<JobListState>({ status: "idle" });
  const [jobCreate, setJobCreate] = useState<JobCreateState>({ status: "idle" });
  const [jobCreateForm, setJobCreateForm] = useState<JobCreateForm>({
    jobRef: "",
    operationRef: "",
    projectRef: "",
    analysisKindRef: "",
    specificationJson: "{}"
  });
  const [developerSnapshot, setDeveloperSnapshot] =
    useState<DeveloperSnapshot | null>(null);
  const [verboseLogging, setVerboseLogging] = useState(readVerboseLogging);
  const verboseLoggingRef = useRef(verboseLogging);
  const probeGeneration = useRef(0);
  const jobListGeneration = useRef(0);
  const jobCreateGeneration = useRef(0);
  const probeAbortController = useRef<AbortController | null>(null);
  const jobListAbortController = useRef<AbortController | null>(null);
  const jobCreateAbortController = useRef<AbortController | null>(null);
  const importGeneration = useRef(0);
  // Keep generation guards because abort cannot roll back a mutation accepted by the server.
  // The latest clicked signed action owns the shared developer details panel;
  // individual result states are still guarded by their own generations.
  const developerDetailsRunId = useRef(0);
  const ports = useMemo<AuthPreviewPorts>(
    () => ({
      importClientSigningJson:
        authPreviewPorts?.importClientSigningJson ?? importClientSigningJson,
      buildSigningMaterial:
        authPreviewPorts?.buildSigningMaterial ?? buildRfc9421SigningMaterial,
      signSigningMaterial:
        authPreviewPorts?.signSigningMaterial ?? signRfc9421SigningMaterial,
      buildProbeUrl: authPreviewPorts?.buildProbeUrl ?? buildAuthProbeUrl,
      runProbe: authPreviewPorts?.runProbe ?? runAuthProbe,
      buildJobCreateUrl: authPreviewPorts?.buildJobCreateUrl ?? buildJobCreateUrl,
      buildUnsignedJobCreateBody:
        authPreviewPorts?.buildUnsignedJobCreateBody ?? buildUnsignedJobCreateBody,
      runJobCreate: authPreviewPorts?.runJobCreate ?? runJobCreate,
      buildJobListUrl: authPreviewPorts?.buildJobListUrl ?? buildJobListUrl,
      runJobList: authPreviewPorts?.runJobList ?? runJobList
    }),
    [authPreviewPorts]
  );

  function invalidateSignedResults() {
    abortActiveRequest(probeAbortController);
    abortActiveRequest(jobListAbortController);
    abortActiveRequest(jobCreateAbortController);
    probeGeneration.current += 1;
    jobListGeneration.current += 1;
    jobCreateGeneration.current += 1;
    setPreview({ status: "idle" });
    setProbe({ status: "idle" });
    setJobList({ status: "idle" });
    setJobCreate({ status: "idle" });
    setDeveloperSnapshot(null);
  }

  useEffect(() => {
    verboseLoggingRef.current = verboseLogging;
    writeVerboseLogging(verboseLogging);
  }, [verboseLogging]);

  useEffect(() => {
    invalidateSignedResults();
  }, [apiClient.origin, credentialRevision]);

  useEffect(() => {
    return () => {
      abortActiveRequest(probeAbortController);
      abortActiveRequest(jobListAbortController);
      abortActiveRequest(jobCreateAbortController);
      abortActiveRequest(fileReadAbortController);
      probeGeneration.current += 1;
      jobListGeneration.current += 1;
      jobCreateGeneration.current += 1;
      importGeneration.current += 1;
    };
  }, []);

  function updateProjectRef(nextProjectRef: string) {
    abortActiveRequest(jobListAbortController);
    jobListGeneration.current += 1;
    setJobList({ status: "idle" });
    setDeveloperSnapshot((snapshot) =>
      snapshot?.owner === "job-list" ? null : snapshot
    );
    setProjectRef(nextProjectRef);
  }

  function updateJobCreateForm(nextForm: Partial<JobCreateForm>) {
    abortActiveRequest(jobCreateAbortController);
    jobCreateGeneration.current += 1;
    setJobCreate({ status: "idle" });
    setDeveloperSnapshot((snapshot) =>
      snapshot?.owner === "job-create" ? null : snapshot
    );
    setJobCreateForm((current) => ({ ...current, ...nextForm }));
  }

  function beginNewJobCreateOperation() {
    updateJobCreateForm({ operationRef: createJobCreateOperationRef() });
  }

  useEffect(() => {
    clearLegacyCredentialStorage();
  }, []);

  useEffect(() => {
    const focusTarget = focusAfterImportRef.current;
    if (focusTarget === null || importing) {
      return;
    }
    const element =
      focusTarget === "file"
        ? fileInputRef.current
        : focusTarget === "paste"
          ? pasteInputRef.current
          : replaceButtonRef.current;
    if (element === null) {
      return;
    }
    focusAfterImportRef.current = null;
    element.focus();
  }, [credential, importing, importMode]);

  function resetFileInput() {
    if (fileInputRef.current !== null) {
      fileInputRef.current.value = "";
    }
  }

  function cancelCredentialImport() {
    importGeneration.current += 1;
    abortActiveRequest(fileReadAbortController);
    setImporting(false);
    setImportError(null);
    setPastedJson("");
    setImportMode(credential === null ? "file" : null);
    resetFileInput();
    focusAfterImportRef.current = credential === null ? "file" : "replace";
  }

  function beginCredentialImport(mode: "file" | "paste") {
    setImportError(null);
    setImportMode(mode);
    if (mode === "paste") {
      setPastedJson("");
      resetFileInput();
      focusAfterImportRef.current = "paste";
    }
    if (mode === "file") {
      focusAfterImportRef.current = "file";
    }
  }

  function finishCredentialImportFailure(message: string) {
    setImporting(false);
    setImportError(message);
    setPastedJson("");
    setImportMode(credential === null ? "file" : null);
    resetFileInput();
    focusAfterImportRef.current = credential === null ? "file" : "replace";
  }

  async function importCredentialText(
    jsonText: string,
    expectedGeneration?: number
  ) {
    const generation = expectedGeneration ?? importGeneration.current + 1;
    importGeneration.current = generation;
    setImporting(true);
    setImportError(null);
    setPastedJson("");
    try {
      if (utf8ByteLength(jsonText) > MAX_CREDENTIAL_DOCUMENT_BYTES) {
        finishCredentialImportFailure(CREDENTIAL_IMPORT_TOO_LARGE_MESSAGE);
        return;
      }
      const imported = await ports.importClientSigningJson(jsonText);
      if (importGeneration.current !== generation) {
        return;
      }
      invalidateSignedResults();
      setCredential(imported);
      setCredentialRevision((current) => current + 1);
      setJobCreateForm((current) =>
        current.operationRef === ""
          ? { ...current, operationRef: createJobCreateOperationRef() }
          : current
      );
      setImporting(false);
      setImportError(null);
      setPastedJson("");
      setImportMode(null);
      resetFileInput();
      focusAfterImportRef.current = "replace";
    } catch (error) {
      if (importGeneration.current !== generation) {
        return;
      }
      finishCredentialImportFailure(safeCredentialImportError(error));
    }
  }

  async function handleCredentialFileChange(
    event: ChangeEvent<HTMLInputElement>
  ) {
    const file = event.currentTarget.files?.[0];
    if (file === undefined) {
      return;
    }
    const generation = importGeneration.current + 1;
    importGeneration.current = generation;
    if (file.size > MAX_CREDENTIAL_DOCUMENT_BYTES) {
      finishCredentialImportFailure(CREDENTIAL_IMPORT_TOO_LARGE_MESSAGE);
      return;
    }
    setImporting(true);
    setImportError(null);
    const fileReadController = new AbortController();
    fileReadAbortController.current = fileReadController;
    try {
      const jsonText = await readBlobText(file, fileReadController.signal);
      if (importGeneration.current !== generation) {
        return;
      }
      await importCredentialText(jsonText, generation);
    } catch {
      if (importGeneration.current !== generation) {
        return;
      }
      finishCredentialImportFailure(
        safeCredentialImportError(new Error("Credential file could not be read."))
      );
    } finally {
      releaseActiveRequest(fileReadAbortController, fileReadController);
    }
  }

  function handlePastedJsonChange(event: ChangeEvent<HTMLTextAreaElement>) {
    const nextValue = event.currentTarget.value;
    if (utf8ByteLength(nextValue) > MAX_CREDENTIAL_DOCUMENT_BYTES) {
      setImportError(CREDENTIAL_IMPORT_TOO_LARGE_MESSAGE);
      return;
    }
    setImportError(null);
    setPastedJson(nextValue);
  }

  function forgetCredential() {
    invalidateSignedResults();
    setCredential(null);
    setCredentialRevision((current) => current + 1);
    setImportMode("file");
    setImportError(null);
    setPastedJson("");
    resetFileInput();
    focusAfterImportRef.current = "file";
  }

  useEffect(() => {
    let cancelled = false;
    const currentCredentialRevision = credentialRevision;
    const currentApiOrigin = apiClient.origin;

    async function refreshPreview() {
      if (credential === null) {
        setPreview({ status: "idle" });
        return;
      }
      if (apiClient.origin.startsWith("http://")) {
        setPreview({ status: "https-required" });
        return;
      }
      setPreview({
        status: "loading",
        credentialRevision: currentCredentialRevision,
        apiOrigin: currentApiOrigin
      });

      try {
        const signingMaterial = await buildProbeSigningMaterial({
          apiClient,
          credential,
          ports
        });
        if (cancelled) {
          return;
        }
        setPreview({
          status: "ready",
          credentialRevision: currentCredentialRevision,
          apiOrigin: currentApiOrigin,
          credentialId: signingMaterial.credentialId,
          fingerprint: credential.publicKeyFingerprint,
          signatureBase: signingMaterial.material.signatureBase,
          probeUrl: signingMaterial.material.url,
          headersToSign: redactHeaderPreview(
            signingMaterial.material.headers,
            signingMaterial.renderSecrets
          )
        });
      } catch {
        if (!cancelled) {
          setPreview({
            status: "invalid",
            credentialRevision: currentCredentialRevision,
            apiOrigin: currentApiOrigin,
            message: "Credential signing preview could not be built."
          });
        }
      }
    }

    void refreshPreview();
    return () => {
      cancelled = true;
    };
  }, [apiClient, credential, credentialRevision, ports]);

  async function runProbeFromCurrentCredential() {
    const currentDeveloperDetailsRunId = developerDetailsRunId.current + 1;
    developerDetailsRunId.current = currentDeveloperDetailsRunId;
    const workflow = beginSignedWorkflow(
      probeGeneration,
      probeAbortController
    );
    if (
      credential === null ||
      !previewMatchesCurrentCredential(preview, credentialRevision, apiClient.origin)
    ) {
      setProbe({
        status: "invalid",
        message: "Enter a valid HTTPS signing credential before running the probe."
      });
      abortActiveRequest(probeAbortController);
      setDeveloperSnapshot(null);
      return;
    }

    setProbe({ status: "running" });
    const currentProbeGeneration = workflow.generation;
    try {
      const signedProbe = await buildSignedProbeContext({
        apiClient,
        credential,
        ports
      });
      if (probeGeneration.current !== currentProbeGeneration) {
        return;
      }
      if (developerDetailsRunId.current === currentDeveloperDetailsRunId) {
        setDeveloperSnapshot({
          owner: "probe",
          method: signedProbe.signedRequest.method,
          url: signedProbe.signedRequest.url,
          headers: signedProbe.redactedHeaders
        });
      }

      const result = await ports.runProbe({
        method: "GET",
        url: signedProbe.signedRequest.url,
        headers: signedProbe.signedRequest.headers,
        signal: workflow.controller.signal
      });
      if (probeGeneration.current !== currentProbeGeneration) {
        return;
      }
      const nextProbe = probeStateFromResult(result, signedProbe.renderSecrets);
      setProbe(nextProbe);
      if (developerDetailsRunId.current === currentDeveloperDetailsRunId) {
        setDeveloperSnapshot({
          owner: "probe",
          method: signedProbe.signedRequest.method,
          url: signedProbe.signedRequest.url,
          headers: signedProbe.redactedHeaders,
          ...developerSnapshotFromResult(result, signedProbe.renderSecrets)
        });
      }
      verboseLog({
        enabled: verboseLoggingRef.current,
        label: "auth-probe",
        headers: signedProbe.signedRequest.headers,
        status: "httpStatus" in result ? result.httpStatus : result.status
      });
    } catch {
      if (probeGeneration.current !== currentProbeGeneration) {
        return;
      }
      setProbe({
        status: "invalid",
        message: "Probe could not be signed."
      });
      if (developerDetailsRunId.current === currentDeveloperDetailsRunId) {
        setDeveloperSnapshot(null);
      }
    } finally {
      releaseActiveRequest(probeAbortController, workflow.controller);
    }
  }

  async function runJobListFromCurrentCredential() {
    const currentDeveloperDetailsRunId = developerDetailsRunId.current + 1;
    developerDetailsRunId.current = currentDeveloperDetailsRunId;
    const workflow = beginSignedWorkflow(
      jobListGeneration,
      jobListAbortController
    );
    if (
      credential === null ||
      !previewMatchesCurrentCredential(preview, credentialRevision, apiClient.origin)
    ) {
      setJobList({
        status: "invalid",
        message: "Enter a valid HTTPS signing credential before listing jobs."
      });
      abortActiveRequest(jobListAbortController);
      setDeveloperSnapshot(null);
      return;
    }

    setJobList({ status: "running" });
    const currentJobListGeneration = workflow.generation;
    try {
      const signedJobList = await buildSignedJobListContext({
        apiClient,
        credential,
        projectRef,
        ports
      });
      if (jobListGeneration.current !== currentJobListGeneration) {
        return;
      }
      if (developerDetailsRunId.current === currentDeveloperDetailsRunId) {
        setDeveloperSnapshot({
          owner: "job-list",
          method: signedJobList.signedRequest.method,
          url: developerSnapshotUrl(
            signedJobList.signedRequest.url,
            signedJobList.renderSecrets,
            ["project_ref"]
          ),
          headers: signedJobList.redactedHeaders
        });
      }

      const result = await ports.runJobList(
        {
          method: "GET",
          url: signedJobList.signedRequest.url,
          headers: signedJobList.signedRequest.headers,
          signal: workflow.controller.signal
        },
        projectRef
      );
      if (jobListGeneration.current !== currentJobListGeneration) {
        return;
      }
      const nextJobList = jobListStateFromResult(
        result,
        signedJobList.renderSecrets
      );
      setJobList(nextJobList);
      if (developerDetailsRunId.current === currentDeveloperDetailsRunId) {
        setDeveloperSnapshot({
          owner: "job-list",
          method: signedJobList.signedRequest.method,
          url: developerSnapshotUrl(
            signedJobList.signedRequest.url,
            signedJobList.renderSecrets,
            ["project_ref"]
          ),
          headers: signedJobList.redactedHeaders,
          ...developerSnapshotFromResult(result, signedJobList.renderSecrets)
        });
      }
      verboseLog({
        enabled: verboseLoggingRef.current,
        label: "job-list",
        headers: signedJobList.signedRequest.headers,
        status: "httpStatus" in result ? result.httpStatus : result.status
      });
    } catch (error) {
      if (jobListGeneration.current !== currentJobListGeneration) {
        return;
      }
      setJobList({
        status: "invalid",
        message: safeSignedActionError(error, "Job list could not be signed.")
      });
      if (developerDetailsRunId.current === currentDeveloperDetailsRunId) {
        setDeveloperSnapshot(null);
      }
    } finally {
      releaseActiveRequest(jobListAbortController, workflow.controller);
    }
  }

  async function runJobCreateFromCurrentCredential() {
    const currentDeveloperDetailsRunId = developerDetailsRunId.current + 1;
    developerDetailsRunId.current = currentDeveloperDetailsRunId;
    const workflow = beginSignedWorkflow(
      jobCreateGeneration,
      jobCreateAbortController
    );
    if (
      credential === null ||
      !previewMatchesCurrentCredential(preview, credentialRevision, apiClient.origin)
    ) {
      setJobCreate({
        status: "invalid",
        message: "Enter a valid HTTPS signing credential before creating a job."
      });
      abortActiveRequest(jobCreateAbortController);
      setDeveloperSnapshot(null);
      return;
    }

    setJobCreate({ status: "running" });
    const currentJobCreateGeneration = workflow.generation;
    try {
      const signedJobCreate = await buildSignedJobCreateContext({
        apiClient,
        credential,
        form: jobCreateForm,
        ports
      });
      if (jobCreateGeneration.current !== currentJobCreateGeneration) {
        return;
      }
      if (developerDetailsRunId.current === currentDeveloperDetailsRunId) {
        setDeveloperSnapshot({
          owner: "job-create",
          method: signedJobCreate.signedRequest.method,
          url: signedJobCreate.signedRequest.url,
          headers: signedJobCreate.redactedHeaders
        });
      }

      const result = await ports.runJobCreate(
        {
          method: signedJobCreate.signedRequest.method,
          url: signedJobCreate.signedRequest.url,
          headers: signedJobCreate.signedRequest.headers,
          body: signedJobCreate.signedRequest.body,
          signal: workflow.controller.signal
        },
        signedJobCreate.expectedIdentifiers
      );
      if (jobCreateGeneration.current !== currentJobCreateGeneration) {
        return;
      }
      const nextJobCreate = jobCreateStateFromResult(
        result,
        signedJobCreate.renderSecrets
      );
      setJobCreate(nextJobCreate);
      if (developerDetailsRunId.current === currentDeveloperDetailsRunId) {
        setDeveloperSnapshot({
          owner: "job-create",
          method: signedJobCreate.signedRequest.method,
          url: signedJobCreate.signedRequest.url,
          headers: signedJobCreate.redactedHeaders,
          ...developerSnapshotFromResult(result, signedJobCreate.renderSecrets)
        });
      }
      verboseLog({
        enabled: verboseLoggingRef.current,
        label: "job-create",
        headers: signedJobCreate.signedRequest.headers,
        status: "httpStatus" in result ? result.httpStatus : result.status
      });
    } catch (error) {
      if (jobCreateGeneration.current !== currentJobCreateGeneration) {
        return;
      }
      setJobCreate({
        status: "invalid",
        message: safeJobCreateActionError(error)
      });
      if (developerDetailsRunId.current === currentDeveloperDetailsRunId) {
        setDeveloperSnapshot(null);
      }
    } finally {
      releaseActiveRequest(jobCreateAbortController, workflow.controller);
    }
  }

  const currentPreview = deriveCurrentPreview(
    preview,
    credential,
    credentialRevision,
    apiClient.origin
  );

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
          aria-busy={importing}
          onSubmit={(event) => event.preventDefault()}
        >
          <div
            className="credential-import-group"
            role="group"
            aria-label="Credential import"
            aria-describedby={
              importError === null
                ? "credential-import-status"
                : "credential-import-status credential-import-error"
            }
          >
            <p
              id="credential-import-status"
              className="credential-status"
              role="status"
            >
              {credentialImportStatus(credential, importMode, importError, importing)}
            </p>
            {credential === null || importMode !== null ? (
              <>
                {importMode === "file" ? (
                  <label className="field" htmlFor="credential-file">
                    <span>API client-signing JSON</span>
                    <input
                      id="credential-file"
                      ref={fileInputRef}
                      type="file"
                      accept="application/json,.json"
                      onChange={(event) => void handleCredentialFileChange(event)}
                      disabled={importing}
                    />
                  </label>
                ) : null}
                <div className="credential-actions">
                  {importMode !== "paste" ? (
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => beginCredentialImport("paste")}
                      disabled={importing}
                    >
                      Paste JSON
                    </button>
                  ) : null}
                  {importMode === "file" && (credential !== null || importing) ? (
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={cancelCredentialImport}
                    >
                      Cancel
                    </button>
                  ) : null}
                </div>
                {importMode === "paste" ? (
                  <div className="paste-import">
                    <label className="preview-block" htmlFor="credential-json">
                      <span>Credential JSON</span>
                      <textarea
                        id="credential-json"
                        ref={pasteInputRef}
                        autoComplete="off"
                        value={pastedJson}
                        onChange={handlePastedJsonChange}
                        disabled={importing}
                      />
                    </label>
                    <div className="credential-actions">
                      <button
                        type="button"
                        className="primary-button"
                        onClick={() => void importCredentialText(pastedJson)}
                        disabled={importing}
                      >
                        {importing ? "Importing credential" : "Import pasted JSON"}
                      </button>
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={cancelCredentialImport}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : null}
              </>
            ) : (
              <fieldset className="credential-summary">
                <legend>Loaded credential</legend>
                <dl className="preview-facts">
                  <div>
                    <dt>Credential ID</dt>
                    <dd>{credential.credentialId}</dd>
                  </div>
                  <div>
                    <dt>Signing</dt>
                    <dd>Ed25519 ready / session-only</dd>
                  </div>
                </dl>
                <div className="credential-actions">
                  <button
                    type="button"
                    className="secondary-button"
                    ref={replaceButtonRef}
                    onClick={() => beginCredentialImport("file")}
                  >
                    Replace
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={forgetCredential}
                  >
                    Forget
                  </button>
                </div>
              </fieldset>
            )}
            {importError !== null ? (
              <p id="credential-import-error" className="credential-error" role="alert">
                {importError}
              </p>
            ) : null}
          </div>
        </form>
      </div>
      <ul className="state-list" aria-label="Workflow state">
        <li>
          <span>Credential</span>
          <strong>{credential === null ? "Not loaded" : "Loaded"}</strong>
        </li>
        <li>
          <span>Signing preview</span>
          <strong role="status">
            {currentPreview.status === "ready"
              ? "Ready"
              : currentPreview.status === "loading"
                ? "Preparing"
                : "Unavailable"}
          </strong>
        </li>
        <li>
          <span>API probe</span>
          <strong>{apiProbeSummary(probe, apiClient.origin)}</strong>
        </li>
      </ul>
      <PreviewPanel
        preview={currentPreview}
        probe={probe}
        projectRef={projectRef}
        jobList={jobList}
        jobCreateForm={jobCreateForm}
        jobCreate={jobCreate}
        verboseLogging={verboseLogging}
        developerSnapshot={developerSnapshot}
        onRunProbe={runProbeFromCurrentCredential}
        onProjectRefChange={updateProjectRef}
        onRunJobList={runJobListFromCurrentCredential}
        onJobCreateFormChange={updateJobCreateForm}
        onNewJobCreateOperation={beginNewJobCreateOperation}
        onRunJobCreate={runJobCreateFromCurrentCredential}
        onVerboseLoggingChange={setVerboseLogging}
      />
    </section>
  );
}

function PreviewPanel({
  preview,
  probe,
  projectRef,
  jobList,
  jobCreateForm,
  jobCreate,
  verboseLogging,
  developerSnapshot,
  onRunProbe,
  onProjectRefChange,
  onRunJobList,
  onJobCreateFormChange,
  onNewJobCreateOperation,
  onRunJobCreate,
  onVerboseLoggingChange
}: {
  preview: PreviewState;
  probe: ProbeState;
  projectRef: string;
  jobList: JobListState;
  jobCreateForm: JobCreateForm;
  jobCreate: JobCreateState;
  verboseLogging: boolean;
  developerSnapshot: DeveloperSnapshot | null;
  onRunProbe: () => void;
  onProjectRefChange: (projectRef: string) => void;
  onRunJobList: () => void;
  onJobCreateFormChange: (form: Partial<JobCreateForm>) => void;
  onNewJobCreateOperation: () => void;
  onRunJobCreate: () => void;
  onVerboseLoggingChange: (enabled: boolean) => void;
}) {
  if (preview.status === "idle") {
    return null;
  }

  if (preview.status === "https-required") {
    return (
      <section className="preview-panel" aria-label="Signing preview">
        <h2>Signing preview</h2>
        <p>Signed requests require an HTTPS API origin.</p>
      </section>
    );
  }

  if (preview.status === "loading") {
    return (
      <section className="preview-panel" aria-label="Signing preview">
        <h2>Signing preview</h2>
        <p role="status">
          Preparing signing preview.
        </p>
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
          <dt>Credential ID</dt>
          <dd>{preview.credentialId}</dd>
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
        <span role="status">
          {probeMessage(probe)}
        </span>
      </div>
      <section className="job-create-panel" aria-label="Create job">
        <h3>Create job</h3>
        <div className="job-create-controls">
          <label className="field" htmlFor="job-create-job-ref">
            <span>job_ref</span>
            <input
              id="job-create-job-ref"
              autoComplete="off"
              value={jobCreateForm.jobRef}
              onChange={(event) =>
                onJobCreateFormChange({ jobRef: event.currentTarget.value })
              }
            />
          </label>
          <div className="operation-ref-control">
            <label className="field" htmlFor="job-create-operation-ref">
              <span>operation_ref</span>
              <input
                id="job-create-operation-ref"
                autoComplete="off"
                value={jobCreateForm.operationRef}
                onChange={(event) =>
                  onJobCreateFormChange({ operationRef: event.currentTarget.value })
                }
              />
            </label>
            <button
              type="button"
              className="secondary-button"
              onClick={onNewJobCreateOperation}
            >
              New operation
            </button>
          </div>
          <label className="field" htmlFor="job-create-project-ref">
            <span>project_ref</span>
            <input
              id="job-create-project-ref"
              autoComplete="off"
              value={jobCreateForm.projectRef}
              onChange={(event) =>
                onJobCreateFormChange({ projectRef: event.currentTarget.value })
              }
            />
          </label>
          <label className="field" htmlFor="job-create-analysis-kind-ref">
            <span>analysis_kind_ref</span>
            <input
              id="job-create-analysis-kind-ref"
              autoComplete="off"
              value={jobCreateForm.analysisKindRef}
              onChange={(event) =>
                onJobCreateFormChange({
                  analysisKindRef: event.currentTarget.value
                })
              }
            />
          </label>
        </div>
        <label className="preview-block">
          <span>specification JSON</span>
          <textarea
            value={jobCreateForm.specificationJson}
            onChange={(event) =>
              onJobCreateFormChange({
                specificationJson: event.currentTarget.value
              })
            }
          />
        </label>
        <div className="probe-actions">
          <button
            type="button"
            className="primary-button"
            onClick={onRunJobCreate}
            disabled={jobCreate.status === "running"}
          >
            {jobCreate.status === "running" ? "Creating job" : "Create job"}
          </button>
          <span role="status">
            {jobCreateMessage(jobCreate)}
          </span>
        </div>
        <JobCreateResultView jobCreate={jobCreate} />
      </section>
      <section className="job-list-panel" aria-label="Job list">
        <div className="job-list-controls">
          <label className="field" htmlFor="project-ref">
            <span>project_ref</span>
            <input
              id="project-ref"
              autoComplete="off"
              value={projectRef}
              onChange={(event) => onProjectRefChange(event.currentTarget.value)}
            />
          </label>
          <button
            type="button"
            className="secondary-button"
            onClick={onRunJobList}
            disabled={jobList.status === "running"}
          >
            {jobList.status === "running" ? "Listing jobs" : "List jobs"}
          </button>
        </div>
        <JobListResultView jobList={jobList} />
      </section>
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

function JobCreateResultView({ jobCreate }: { jobCreate: JobCreateState }) {
  if (jobCreate.status !== "success") {
    return null;
  }
  return (
    <div className="job-create-result">
      <p>
        Created ({jobCreate.httpStatus}): {jobCreate.response.jobRef}
      </p>
      <dl className="preview-facts">
        <div>
          <dt>operation_ref</dt>
          <dd>{jobCreate.response.operationRef}</dd>
        </div>
        <div>
          <dt>project_ref</dt>
          <dd>{jobCreate.response.projectRef}</dd>
        </div>
        <div>
          <dt>analysis_kind_ref</dt>
          <dd>{jobCreate.response.analysisKindRef}</dd>
        </div>
        <div>
          <dt>specification fingerprint</dt>
          <dd>{jobCreate.response.specificationFingerprint}</dd>
        </div>
      </dl>
    </div>
  );
}

function previewMatchesCurrentCredential(
  preview: PreviewState,
  credentialRevision: number,
  apiOrigin: string
): preview is Extract<PreviewState, { status: "ready" }> {
  return (
    preview.status === "ready" &&
    preview.credentialRevision === credentialRevision &&
    preview.apiOrigin === apiOrigin
  );
}

function deriveCurrentPreview(
  preview: PreviewState,
  credential: ImportedSigningCredential | null,
  credentialRevision: number,
  apiOrigin: string
): PreviewState {
  if (credential === null) {
    return { status: "idle" };
  }
  if (apiOrigin.startsWith("http://")) {
    return { status: "https-required" };
  }
  if (
    (preview.status === "ready" ||
      preview.status === "loading" ||
      preview.status === "invalid") &&
    preview.credentialRevision === credentialRevision &&
    preview.apiOrigin === apiOrigin
  ) {
    return preview;
  }
  return {
    status: "loading",
    credentialRevision,
    apiOrigin
  };
}

function JobListResultView({ jobList }: { jobList: JobListState }) {
  if (jobList.status === "idle") {
    return (
      <p role="status">
        Job list not run.
      </p>
    );
  }
  if (jobList.status === "running") {
    return (
      <p role="status">
        Listing jobs.
      </p>
    );
  }
  if (jobList.status === "invalid") {
    return (
      <p role="status">
        {jobList.message}
      </p>
    );
  }
  if (jobList.status !== "success") {
    return (
      <p role="status">
        {jobListMessage(jobList)}
      </p>
    );
  }

  return (
    <div className="job-list-result">
      <p role="status">
        First page ({jobList.httpStatus}): {jobList.response.jobs.length} jobs
      </p>
      {jobList.response.jobs.length > 0 ? (
        <ul>
          {jobList.response.jobs.map((job) => (
            <li key={job.jobRef}>
              <strong>{job.jobRef}</strong>
              <span>
                {job.state} | {job.createdAt} | {job.analysisKindRef}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {jobList.response.nextCursor === null ? null : <p>More jobs available.</p>}
    </div>
  );
}

async function buildSignedProbeContext({
  apiClient,
  credential,
  ports
}: {
  apiClient: ReturnType<typeof createApiClient>;
  credential: ImportedSigningCredential;
  ports: AuthPreviewPorts;
}): Promise<SignedProbeContext> {
  const signingMaterial = await buildProbeSigningMaterial({
    apiClient,
    credential,
    ports
  });
  const signedRequest = await ports.signSigningMaterial(
    credential,
    signingMaterial.material
  );

  return {
    signedRequest,
    credentialId: signingMaterial.credentialId,
    signatureBase: signingMaterial.material.signatureBase,
    redactedHeaders: redactHeaderPreview(signedRequest.headers),
    renderSecrets: [
      ...signingMaterial.renderSecrets,
      ...Object.values(signedRequest.headers)
    ]
  };
}

async function buildProbeSigningMaterial({
  apiClient,
  credential,
  ports
}: {
  apiClient: ReturnType<typeof createApiClient>;
  credential: ImportedSigningCredential;
  ports: AuthPreviewPorts;
}): Promise<SigningMaterialContext> {
  return buildSigningMaterialContext({
    credentialId: credential.credentialId,
    url: ports.buildProbeUrl(apiClient),
    ports
  });
}

async function buildSignedJobListContext({
  apiClient,
  credential,
  projectRef,
  ports
}: {
  apiClient: ReturnType<typeof createApiClient>;
  credential: ImportedSigningCredential;
  projectRef: string;
  ports: AuthPreviewPorts;
}): Promise<SignedJobListContext> {
  const url = ports.buildJobListUrl(apiClient, { projectRef, limit: 10 });
  const signingMaterial = await buildSigningMaterialContext({
    credentialId: credential.credentialId,
    url,
    ports
  });
  const signedRequest = await ports.signSigningMaterial(
    credential,
    signingMaterial.material
  );

  return {
    credentialId: signingMaterial.credentialId,
    signedRequest,
    redactedHeaders: redactHeaderPreview(signedRequest.headers),
    renderSecrets: [
      ...signingMaterial.renderSecrets,
      ...jobListRenderSecrets(projectRef),
      ...Object.values(signedRequest.headers)
    ]
  };
}

async function buildSignedJobCreateContext({
  apiClient,
  credential,
  form,
  ports
}: {
  apiClient: ReturnType<typeof createApiClient>;
  credential: ImportedSigningCredential;
  form: JobCreateForm;
  ports: AuthPreviewPorts;
}): Promise<SignedJobCreateContext> {
  const specification = parseSpecificationJson(form.specificationJson);
  const body = ports.buildUnsignedJobCreateBody({
    jobRef: form.jobRef,
    operationRef: form.operationRef,
    projectRef: form.projectRef,
    analysisKindRef: form.analysisKindRef,
    specification
  });
  const signingMaterial = await buildSigningMaterialContext({
    method: "POST",
    credentialId: credential.credentialId,
    url: ports.buildJobCreateUrl(apiClient),
    body,
    contentType: "application/json",
    ports
  });
  const signedRequest = await ports.signSigningMaterial(
    credential,
    signingMaterial.material
  );

  if (signedRequest.method !== "POST") {
    throw new Error("Job-create signing produced a non-POST request.");
  }
  const signedBody = signedRequest.body;
  if (typeof signedBody !== "string") {
    throw new Error("Job-create signing produced a POST request without a string body.");
  }
  if (signedBody !== body) {
    throw new Error("Job-create signing changed the request body.");
  }
  const signedPostRequest = {
    method: "POST" as const,
    url: signedRequest.url,
    headers: signedRequest.headers,
    body: signedBody,
    coveredComponents: signedRequest.coveredComponents,
    nonce: signedRequest.nonce,
    created: signedRequest.created,
    expires: signedRequest.expires
  };
  return {
    credentialId: signingMaterial.credentialId,
    signedRequest: signedPostRequest,
    redactedHeaders: redactHeaderPreview(signedRequest.headers),
    renderSecrets: jobCreateRenderSecrets({
      signingSecrets: signingMaterial.renderSecrets,
      signedHeaders: signedRequest.headers,
      body: signedBody,
      rawSpecificationJson: form.specificationJson,
      specification,
      form
    }),
    expectedIdentifiers: {
      jobRef: form.jobRef,
      operationRef: form.operationRef,
      projectRef: form.projectRef,
      analysisKindRef: form.analysisKindRef
    }
  };
}

async function buildSigningMaterialContext({
  method = "GET",
  credentialId,
  url,
  body,
  contentType,
  ports
}: {
  method?: "GET" | "POST";
  credentialId: string;
  url: string;
  body?: string;
  contentType?: string;
  ports: AuthPreviewPorts;
}): Promise<SigningMaterialContext> {
  const material = await ports.buildSigningMaterial({
    method,
    url,
    credentialId,
    ...(body === undefined ? {} : { body }),
    ...(contentType === undefined ? {} : { contentType })
  });

  return {
    credentialId,
    material,
    renderSecrets: [credentialId]
  };
}

function parseSpecificationJson(value: string): JsonIntegerTree {
  try {
    return JSON.parse(value) as JsonIntegerTree;
  } catch {
    throw new Error("Job-create specification must be valid JSON.");
  }
}

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

function beginSignedWorkflow(
  generation: { current: number },
  controller: { current: AbortController | null }
): { generation: number; controller: AbortController } {
  abortActiveRequest(controller);
  generation.current += 1;
  const nextController = new AbortController();
  controller.current = nextController;
  return { generation: generation.current, controller: nextController };
}

function abortActiveRequest(controller: { current: AbortController | null }) {
  controller.current?.abort();
  controller.current = null;
}

function releaseActiveRequest(
  controller: { current: AbortController | null },
  expectedController: AbortController
) {
  if (controller.current === expectedController) {
    controller.current = null;
  }
}

async function readBlobText(blob: Blob, signal?: AbortSignal): Promise<string> {
  if (typeof FileReader !== "undefined") {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      const cleanup = () => {
        signal?.removeEventListener("abort", abortReader);
      };
      const abortReader = () => {
        reader.abort();
      };
      if (signal?.aborted) {
        reject(new Error("Credential file read was aborted."));
        return;
      }
      signal?.addEventListener("abort", abortReader, { once: true });
      reader.onload = () => {
        cleanup();
        if (typeof reader.result === "string") {
          resolve(reader.result);
        } else {
          reject(new Error("Credential file could not be read."));
        }
      };
      reader.onerror = () => {
        cleanup();
        reject(reader.error ?? new Error("Credential file could not be read."));
      };
      reader.onabort = () => {
        cleanup();
        reject(new Error("Credential file read was aborted."));
      };
      reader.readAsText(blob);
    });
  }

  if (signal?.aborted) {
    throw new Error("Credential file read was aborted.");
  }
  const blobWithText = blob as Blob & { text?: () => Promise<string> };
  if (typeof blobWithText.text === "function") {
    const text = await blobWithText.text();
    if (signal?.aborted) {
      throw new Error("Credential file read was aborted.");
    }
    return text;
  }
  if (typeof blob.arrayBuffer === "function") {
    const text = new TextDecoder().decode(await blob.arrayBuffer());
    if (signal?.aborted) {
      throw new Error("Credential file read was aborted.");
    }
    return text;
  }
  throw new Error("Credential file could not be read.");
}

function safeCredentialImportError(error: unknown): string {
  if (error instanceof ClientSigningImportError) {
    return error.message;
  }
  return "Client-signing credential import failed. The document could not be imported.";
}

function credentialImportStatus(
  credential: ImportedSigningCredential | null,
  importMode: "file" | "paste" | null,
  importError: string | null,
  importing: boolean
): string {
  if (importing) {
    return "Importing credential.";
  }
  if (importError !== null) {
    return "Credential import failed.";
  }
  if (credential !== null && importMode === null) {
    return "Credential loaded.";
  }
  return "Choose a JSON file or paste a credential.";
}

function safeSignedActionError(error: unknown, fallback: string): string {
  if (!(error instanceof Error)) {
    return fallback;
  }
  const safeMessages = new Set([
    "Project reference is required for the job-list query."
  ]);
  return safeMessages.has(error.message) ? error.message : fallback;
}

function safeJobCreateActionError(error: unknown): string {
  const fallback = "Job create could not be signed.";
  if (!(error instanceof Error)) {
    return fallback;
  }
  const safeMessages = new Set([
    "Job-create job_ref must be public non-empty text.",
    "Job-create operation_ref must be public non-empty text.",
    "Job-create project_ref must be public non-empty text.",
    "Job-create analysis_kind_ref must be public non-empty text.",
    "Job-create body exceeds the API contract body budget.",
    "Job-create specification must be valid JSON.",
    "Job-create specification must be a JSON integer tree."
  ]);
  return safeMessages.has(error.message) ? error.message : fallback;
}

function collectJsonIntegerTreeStringLeaves(
  value: JsonIntegerTree
): string[] {
  if (typeof value === "string") {
    return value === "" ? [] : [value];
  }
  if (Array.isArray(value)) {
    return value.flatMap(collectJsonIntegerTreeStringLeaves);
  }
  if (value !== null && typeof value === "object") {
    return Object.values(value).flatMap(collectJsonIntegerTreeStringLeaves);
  }
  return [];
}

function jobCreateRenderSecrets({
  signingSecrets,
  signedHeaders,
  body,
  rawSpecificationJson,
  specification,
  form
}: {
  signingSecrets: readonly string[];
  signedHeaders: Record<string, string>;
  body: string;
  rawSpecificationJson: string;
  specification: JsonIntegerTree;
  form: JobCreateForm;
}): string[] {
  const serializedSpecification = JSON.stringify(specification);
  // redactText is substring based. Keep full body-bearing values protected, but
  // only redact high-entropy fragments so short values like "id" or "nmr" do
  // not erase useful API problem titles.
  return [
    ...signingSecrets,
    ...Object.values(signedHeaders),
    ...nonEmptySecrets([body, rawSpecificationJson, serializedSpecification]),
    ...collectJsonIntegerTreeStringLeaves(specification).filter(
      isHighSignalTextSecret
    ),
    ...[
      form.jobRef,
      form.operationRef,
      form.projectRef,
      form.analysisKindRef
    ].filter(isHighSignalIdentifierSecret)
  ];
}

function nonEmptySecrets(values: readonly string[]): string[] {
  return values.filter((value) => value !== "");
}

function isHighSignalTextSecret(value: string): boolean {
  return value.length >= 8;
}

function isHighSignalIdentifierSecret(value: string): boolean {
  return value.length >= 8 || /^[A-Za-z][A-Za-z0-9_-]*:.+$/.test(value);
}

function jobListRenderSecrets(projectRef: string): string[] {
  if (!isHighSignalIdentifierSecret(projectRef)) {
    return [];
  }
  return [projectRef, encodeQueryComponent(projectRef)];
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
  result: AuthProbeResult | JobListResult | JobCreateResult,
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

function jobCreateStateFromResult(
  result: JobCreateResult,
  secrets: readonly string[] = []
): JobCreateState {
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

function jobListStateFromResult(
  result: JobListResult,
  secrets: readonly string[] = []
): JobListState {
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
    case "reached-protected-route":
      return `Signed route reached (${probe.httpStatus})`;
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

function jobListMessage(jobList: Exclude<JobListState, { status: "success" }>): string {
  switch (jobList.status) {
    case "idle":
      return "Job list not run";
    case "running":
      return "Listing jobs";
    case "invalid":
      return jobList.message;
    case "auth-failure":
      return `Auth failure (${jobList.httpStatus}): ${jobList.title}`;
    case "clock-skew":
      return `Likely clock skew (${jobList.httpStatus}): ${jobList.title}`;
    case "problem":
      return `Problem (${jobList.httpStatus}): ${jobList.title}`;
    case "malformed-success":
      return `Malformed job-list response (${jobList.httpStatus}): ${jobList.title}`;
    case "network-error":
      return `Network error: ${jobList.message}`;
  }
}

function jobCreateMessage(jobCreate: JobCreateState): string {
  switch (jobCreate.status) {
    case "idle":
      return "Create not run";
    case "running":
      return "Creating job";
    case "invalid":
      return jobCreate.message;
    case "success":
      return `Success (${jobCreate.httpStatus})`;
    case "auth-failure":
      return `Auth failure (${jobCreate.httpStatus}): ${jobCreate.title}`;
    case "clock-skew":
      return `Likely clock skew (${jobCreate.httpStatus}): ${jobCreate.title}`;
    case "problem":
      return `Problem (${jobCreate.httpStatus}): ${jobCreate.title}`;
    case "malformed-success":
      return `Malformed job-create response (${jobCreate.httpStatus}): ${jobCreate.title}`;
    case "network-error":
      return `Network error: ${jobCreate.message}`;
  }
}

function developerSnapshotText(snapshot: DeveloperSnapshot | null): string {
  if (snapshot === null) {
    return "No signed request has run.";
  }
  return JSON.stringify(snapshot, null, 2);
}

function developerSnapshotUrl(
  url: string,
  secrets: readonly string[],
  redactedQueryParams: readonly string[] = []
): string {
  // Signed URLs can carry caller scope in the query string. Keep enough shape
  // for debugging without echoing the project boundary into shared diagnostics.
  try {
    const parsedUrl = new URL(url);
    for (const paramName of redactedQueryParams) {
      if (parsedUrl.searchParams.has(paramName)) {
        parsedUrl.searchParams.set(paramName, "[redacted]");
      }
    }
    return redactText(parsedUrl.toString(), secrets);
  } catch {
    return redactText(url, secrets);
  }
}
