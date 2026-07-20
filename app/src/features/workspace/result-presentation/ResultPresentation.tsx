import { useEffect, useId, useMemo, useState } from "react";
import type { KeyboardEvent, RefObject } from "react";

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
import { decodeUtf8ResultText } from "./result-text";
import { SmilesBrowserTools } from "./SmilesBrowserTools";

export function ResultPresentation({
  response,
  statusRef
}: {
  response: JobAnalysisResultReadSuccess;
  statusRef: RefObject<HTMLDivElement>;
}) {
  const bytes = useMemo(() => {
    const canonical = parseCanonicalBase64(response.canonicalResultBase64);
    if (canonical?.decodedByteLength !== response.resultByteLength) {
      throw new Error("Downloaded AnalysisResult bytes are internally inconsistent.");
    }
    return canonicalBase64Bytes(canonical);
  }, [response.canonicalResultBase64, response.resultByteLength]);
  const resultText = useMemo(() => decodeUtf8ResultText(bytes), [bytes]);
  const preview = useMemo(() => prepareResultPreview(resultText), [resultText]);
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
    <>
      <div
        ref={statusRef}
        tabIndex={-1}
        role="region"
        aria-label="Result content"
        className="result-read-view"
      >
        <h4>Result content</h4>
        <p role="status">
          Downloaded bytes match the SHA-256 and byte length reported by the API.
        </p>
        <p>
          {formatByteCount(response.resultByteLength)}. This is a byte check,
          not scientific validation. Preview is for reading; the download
          contains the same bytes fetched from the API.
        </p>
        <ResultPreview
          preview={preview}
          chosenKind={chosenKind}
          onChoose={(kind) => setChoice({ sourceKey, kind })}
        />
        {downloadUrl === null ? (
          <p role="status">
            Downloading result bytes is not supported by this browser.
          </p>
        ) : downloadUrl === undefined ? null : (
          <a
            href={downloadUrl}
            download={resultFilename(response)}
            className="secondary-button"
          >
            Download result bytes
          </a>
        )}
      </div>
      <SmilesBrowserTools key={sourceKey} text={resultText} />
    </>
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
  const tabsId = useId();
  if (preview.kind === "non-text") {
    return (
      <section className="result-preview" aria-label="Result preview">
        <h5>Preview unavailable</h5>
        <p>
          This result is not valid UTF-8 text. Download the result bytes to open
          it with another tool.
        </p>
      </section>
    );
  }

  const formatted = preview.kind === "json" && chosenKind === "formatted-json";
  const selected = formatted ? preview.formattedJson : preview.originalText;
  const previewLabel = formatted ? "Formatted JSON preview" : "Text preview";
  const activeTabId = `${tabsId}-${formatted ? "json" : "text"}-tab`;
  const panelId = `${tabsId}-panel`;
  return (
    <section className="result-preview" aria-label="Result preview">
      {preview.kind === "json" ? (
        <div className="result-preview-tabs" role="tablist" aria-label="Result view">
          <button
            type="button"
            role="tab"
            id={`${tabsId}-json-tab`}
            aria-controls={panelId}
            aria-selected={formatted}
            tabIndex={formatted ? 0 : -1}
            data-preview-kind="formatted-json"
            onClick={() => onChoose("formatted-json")}
            onKeyDown={(event) => handlePreviewTabKeyDown(event, onChoose)}
          >
            Formatted JSON
          </button>
          <button
            type="button"
            role="tab"
            id={`${tabsId}-text-tab`}
            aria-controls={panelId}
            aria-selected={!formatted}
            tabIndex={formatted ? -1 : 0}
            data-preview-kind="original-text"
            onClick={() => onChoose("original-text")}
            onKeyDown={(event) => handlePreviewTabKeyDown(event, onChoose)}
          >
            Text
          </button>
        </div>
      ) : null}
      <p>
        {formatted
          ? "Whitespace is formatted for reading."
          : "Decoded as UTF-8."}{" "}
        Potentially misleading controls are shown as visible escapes; tabs and
        Unicode joiners are preserved.
      </p>
      <pre
        tabIndex={0}
        {...(preview.kind === "json"
          ? {
              id: panelId,
              role: "tabpanel",
              "aria-labelledby": activeTabId
            }
          : { "aria-label": previewLabel })}
      >
        {selected.text}
      </pre>
      {selected.truncated ? (
        <p>Preview truncated; download the result bytes to inspect all content.</p>
      ) : null}
    </section>
  );
}

function handlePreviewTabKeyDown(
  event: KeyboardEvent<HTMLButtonElement>,
  onChoose: (kind: ResultPreviewKind) => void
): void {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  event.preventDefault();
  const currentKind = event.currentTarget.dataset.previewKind;
  const kind = event.key === "Home"
    ? "formatted-json"
    : event.key === "End"
      ? "original-text"
      : currentKind === "formatted-json"
        ? "original-text"
        : "formatted-json";
  onChoose(kind);
  event.currentTarget.parentElement
    ?.querySelector<HTMLButtonElement>(`[data-preview-kind="${kind}"]`)
    ?.focus();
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

function resultFilename(response: JobAnalysisResultReadSuccess): string {
  const identity = `${response.analysisResultRef}--${response.resultSchemaId}`
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${identity || "analysis-result"}.bin`;
}
