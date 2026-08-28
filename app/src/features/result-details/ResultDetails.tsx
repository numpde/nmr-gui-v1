import type { CSSProperties, ReactNode } from "react";

import type { AnalysisResultRef } from "../../api/analysis-result-ref";
import type { JobAnalysisResultReadSuccess } from "../../api/job-analysis-result-read";
import { CopyValueButton } from "../../ui/CopyValueButton";
import { DetailCard } from "../../ui/DetailCard";
import { DetailFacts } from "../../ui/DetailFacts";
import { formatByteCount } from "../../ui/format-byte-count";
import { InlineDisclosure } from "../../ui/InlineDisclosure";
import { OpaqueIdentifier } from "../../ui/OpaqueIdentifier";
import { RelativeTime } from "../RelativeTime";
import "./result-details.css";

type ResultProvenance = Pick<
  JobAnalysisResultReadSuccess,
  | "providerRef"
  | "executionAttemptRef"
  | "createdAt"
  | "resultSchemaId"
  | "resultByteLength"
  | "resultFingerprint"
>;

type ResultDetailsProps = Readonly<{
  reference: AnalysisResultRef;
  facts?: ResultProvenance;
  style?: CSSProperties;
  children?: ReactNode;
} & (
  | { mode: "summary"; href?: string }
  | { mode: "detail"; href?: never }
)>;

export function ResultDetails({
  reference,
  facts,
  style,
  mode,
  href,
  children
}: ResultDetailsProps) {
  const summary = <ResultSummaryContent
    reference={reference}
    {...(facts === undefined ? {} : { facts })}
    copy={mode === "detail" ? "always" : "never"}
  />;
  return <DetailCard
    className={`result-details${
      mode === "summary" ? " result-details--summary" : ""
    }`}
    style={style}
  >
    {href === undefined ? (
      <div className="result-details__summary">{summary}</div>
    ) : (
      <a
        className="result-details__link"
        data-card-activation
        href={href}
        target="_blank"
        rel="noopener"
        draggable={false}
        aria-label={`Open Result ${reference}`}
      >{summary}</a>
    )}
    {mode === "summary" ? (
      <CopyValueButton value={reference} label="Result reference" />
    ) : null}
    {facts === undefined ? null : (
      <InlineDisclosure
        label="Additional Result details"
        initiallyExpanded={mode === "detail"}
      >
        <ResultAdditionalFacts
          facts={facts}
          copy={mode === "detail" ? "always" : "when-compacted"}
        />
      </InlineDisclosure>
    )}
    {children}
  </DetailCard>;
}

function ResultSummaryContent({
  reference,
  facts,
  copy
}: Readonly<{
  reference: AnalysisResultRef;
  facts?: ResultProvenance;
  copy: "always" | "never";
}>) {
  return <>
    <strong
      className="result-details__heading"
      title={facts?.resultSchemaId}
    >
      {facts?.resultSchemaId ?? <ResultIdentifier
        value={reference}
        label="result reference"
        copy={copy}
      />}
    </strong>
    {facts === undefined ? null : (
      <>
        <span className="result-details__reference">
          <ResultIdentifier
            value={reference}
            label="result reference"
            copy={copy}
          />
        </span>
        <small className="result-details__metadata">
          <ResultIdentifier
            value={facts.providerRef}
            label="provider reference"
            copy={copy}
          />
          <span className="result-details__size">
            <span aria-hidden="true">·</span>{" "}
            {formatByteCount(facts.resultByteLength)}
          </span>
        </small>
      </>
    )}
  </>;
}

function ResultAdditionalFacts({
  facts,
  copy
}: Readonly<{
  facts: ResultProvenance;
  copy: "always" | "when-compacted";
}>) {
  return <DetailFacts>
    <dt>Execution attempt</dt>
    <dd><ResultIdentifier
      value={facts.executionAttemptRef}
      label="execution attempt reference"
      copy={copy}
    /></dd>
    <dt>Created</dt>
    <dd><RelativeTime timestamp={facts.createdAt} /></dd>
    <dt>SHA-256</dt>
    <dd><ResultIdentifier
      value={facts.resultFingerprint}
      label="result SHA-256"
      copy={copy}
    /></dd>
  </DetailFacts>;
}

function ResultIdentifier({
  value,
  label,
  copy
}: Readonly<{
  value: string;
  label: string;
  copy: "always" | "when-compacted" | "never";
}>) {
  return <OpaqueIdentifier
    value={value}
    label={label}
    copy={copy}
  />;
}
