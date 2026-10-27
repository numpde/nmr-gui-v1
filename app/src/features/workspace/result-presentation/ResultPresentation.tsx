import { useEffect, useId, useMemo, useState } from "react";
import type { KeyboardEvent } from "react";

import { canonicalBase64Bytes } from "../../../protocol/canonical-base64";
import {
  prepareResultPreview,
  type PreparedResultPreview,
  type ResultPreviewKind
} from "./generic-result-preview";
import { FeatureErrorBoundary } from "../../../ui/FeatureErrorBoundary";
import { decodeUtf8ResultText } from "./result-text";
import { SmilesBrowserTools } from "./SmilesBrowserTools";
import type { ResultPresentationSource } from "./result-presentation-source";
import "./result-presentation.css";
import { RESULT_TOOL_LABELS } from "./result-display-presentation";

export function ResultPresentation({
  source,
  headingLevel = 4
}: {
  source: ResultPresentationSource;
  headingLevel?: 2 | 4;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h4";
  const previewHeadingLevel = headingLevel === 2 ? 3 : 5;
  const resultEncoding = source.canonicalResultBase64.encoded;
  const bytes = useMemo(
    () => canonicalBase64Bytes(source.canonicalResultBase64),
    [resultEncoding]
  );
  const resultText = useMemo(() => decodeUtf8ResultText(bytes), [bytes]);
  const preview = useMemo(() => prepareResultPreview(resultText), [resultText]);
  const sourceKey = `${source.analysisResultRef}:${source.resultFingerprint}`;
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
      setDownload({ source: resultEncoding, url: null });
      return;
    }
    let url: string;
    try {
      url = URL.createObjectURL(
        new Blob([bytes.buffer], { type: "application/octet-stream" })
      );
    } catch {
      setDownload({ source: resultEncoding, url: null });
      return;
    }
    setDownload({ source: resultEncoding, url });
    return () => URL.revokeObjectURL(url);
  }, [bytes, resultEncoding]);

  const downloadUrl =
    download?.source === resultEncoding
      ? download.url
      : undefined;
  return (
    <>
      <div
        role="region"
        aria-label="Result content"
        className="result-read-view"
      >
        <Heading>Result content</Heading>
        <ResultPreview
          preview={preview}
          chosenKind={chosenKind}
          headingLevel={previewHeadingLevel}
          onChoose={(kind) => setChoice({ sourceKey, kind })}
        />
        {downloadUrl === null ? (
          <p role="status">
            Downloading result bytes is not supported by this browser.
          </p>
        ) : downloadUrl === undefined ? null : (
          <a
            href={downloadUrl}
            download={resultFilename(source)}
            className="secondary-button"
          >
            Download result bytes
          </a>
        )}
      </div>
      <FeatureErrorBoundary
        label={RESULT_TOOL_LABELS.moleculeBrowser}
        retryLabel="Retry molecule browser"
      >
        <SmilesBrowserTools text={resultText} headingLevel={headingLevel} />
      </FeatureErrorBoundary>
    </>
  );
}

function ResultPreview({
  preview,
  chosenKind,
  headingLevel,
  onChoose
}: {
  preview: PreparedResultPreview;
  chosenKind: ResultPreviewKind | undefined;
  headingLevel: 3 | 5;
  onChoose: (kind: ResultPreviewKind) => void;
}) {
  const tabsId = useId();
  const Heading = headingLevel === 3 ? "h3" : "h5";
  if (preview.kind === "non-text") {
    return (
      <section className="result-preview" aria-label="Result preview">
        <Heading>Preview unavailable</Heading>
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
            title="Formatted JSON"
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
            title="Text"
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

function resultFilename(source: ResultPresentationSource): string {
  const identity = `${source.analysisResultRef}--${source.resultSchemaId}`
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${identity || "analysis-result"}.bin`;
}
