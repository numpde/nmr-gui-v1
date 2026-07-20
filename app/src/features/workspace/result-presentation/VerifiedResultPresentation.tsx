import { useEffect, useMemo, useState } from "react";
import type { RefObject } from "react";

import type { JobAnalysisResultReadSuccess } from "../../../api/job-analysis-result-read";
import {
  canonicalBase64Bytes,
  parseCanonicalBase64
} from "../../../protocol/canonical-base64";
import {
  prepareResultPreview,
  type PreparedResultPreview,
  type ResultPreviewKind
} from "./generic-result-preview";
import { formatByteCount } from "../../../ui/format-byte-count";

export function VerifiedResultPresentation({
  response,
  statusRef
}: {
  response: JobAnalysisResultReadSuccess;
  statusRef: RefObject<HTMLDivElement>;
}) {
  const bytes = useMemo(() => {
    const canonical = parseCanonicalBase64(response.canonicalResultBase64);
    if (canonical?.decodedByteLength !== response.resultByteLength) {
      throw new Error("Verified AnalysisResult evidence is internally inconsistent.");
    }
    return canonicalBase64Bytes(canonical);
  }, [response.canonicalResultBase64, response.resultByteLength]);
  const preview = useMemo(() => prepareResultPreview(bytes), [bytes]);
  const sourceKey = `${response.analysisResultRef}:${response.resultFingerprint}`;
  const [choice, setChoice] = useState<Readonly<{
    sourceKey: string;
    kind: ResultPreviewKind;
  }>>();
  const chosenKind = selectedPreviewKind(preview, sourceKey, choice);
  const [download, setDownload] = useState<{
    source: string;
    url: string | null;
  }>();

  useEffect(() => {
    if (
      typeof URL.createObjectURL !== "function" ||
      typeof URL.revokeObjectURL !== "function"
    ) {
      setDownload({ source: response.canonicalResultBase64, url: null });
      return;
    }
    let url: string;
    try {
      url = URL.createObjectURL(
        new Blob([bytes.buffer], { type: "application/octet-stream" })
      );
    } catch {
      setDownload({ source: response.canonicalResultBase64, url: null });
      return;
    }
    setDownload({ source: response.canonicalResultBase64, url });
    return () => URL.revokeObjectURL(url);
  }, [bytes, response.canonicalResultBase64]);

  const downloadUrl =
    download?.source === response.canonicalResultBase64
      ? download.url
      : undefined;
  return (
    <div
      ref={statusRef}
      tabIndex={-1}
      role="region"
      aria-label="Verified result"
      className="result-read-view"
    >
      <h4>Verified result</h4>
      <p role="status">Integrity verified. SHA-256 and byte length match.</p>
      <p>
        {formatByteCount(response.resultByteLength)}. Preview is for reading;
        download preserves the exact verified bytes.
      </p>
      <ResultPreview
        preview={preview}
        chosenKind={chosenKind}
        onChoose={(kind) => setChoice({ sourceKey, kind })}
      />
      {downloadUrl === null ? (
        <p role="status">Downloading exact results is not supported by this browser.</p>
      ) : downloadUrl === undefined ? null : (
        <a
          href={downloadUrl}
          download={verifiedResultFilename(response)}
          className="secondary-button"
        >
          Download exact result
        </a>
      )}
    </div>
  );
}

function ResultPreview({
  preview,
  chosenKind,
  onChoose
}: {
  preview: PreparedResultPreview;
  chosenKind: ResultPreviewKind | undefined;
  onChoose: (kind: ResultPreviewKind) => void;
}) {
  if (preview.kind === "non-text") {
    return (
      <section className="result-preview" aria-label="Result preview">
        <h5>Preview unavailable</h5>
        <p>
          This result is not valid UTF-8 text. Download the exact result to open
          it with another tool.
        </p>
      </section>
    );
  }

  const formatted = preview.kind === "json" && chosenKind === "formatted-json";
  const selected = formatted ? preview.formattedJson : preview.originalText;
  const previewLabel = formatted ? "Formatted JSON preview" : "Text preview";
  return (
    <section className="result-preview" aria-label="Result preview">
      {preview.kind === "json" ? (
        <fieldset className="result-preview-format">
          <legend>Preview format</legend>
          <label>
            <input
              type="radio"
              name="verified-result-preview-format"
              checked={formatted}
              onChange={() => onChoose("formatted-json")}
            />
            Formatted JSON
          </label>
          <label>
            <input
              type="radio"
              name="verified-result-preview-format"
              checked={!formatted}
              onChange={() => onChoose("original-text")}
            />
            Text
          </label>
        </fieldset>
      ) : null}
      <p>
        {formatted
          ? "Whitespace is formatted for reading."
          : "Decoded as UTF-8."}{" "}
        Potentially misleading controls are shown as visible escapes; tabs and
        Unicode joiners are preserved.
      </p>
      <pre tabIndex={0} aria-label={previewLabel}>{selected.text}</pre>
      {selected.truncated ? (
        <p>Preview truncated; download the exact result to inspect all verified bytes.</p>
      ) : null}
    </section>
  );
}

function selectedPreviewKind(
  preview: PreparedResultPreview,
  sourceKey: string,
  choice: Readonly<{ sourceKey: string; kind: ResultPreviewKind }> | undefined
): ResultPreviewKind | undefined {
  if (preview.kind === "non-text") return undefined;
  if (preview.kind === "text") return "original-text";
  return choice?.sourceKey === sourceKey ? choice.kind : "formatted-json";
}

function verifiedResultFilename(response: JobAnalysisResultReadSuccess): string {
  const identity = `${response.analysisResultRef}--${response.resultSchemaId}`
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${identity || "analysis-result"}.bin`;
}
