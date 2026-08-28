import type { CSSProperties, ReactNode } from "react";

import type { AnalysisResultRef } from "../../api/analysis-result-ref";
import type { JobAnalysisResultReadSuccess } from "../../api/job-analysis-result-read";
import { CopyValueButton } from "../../ui/CopyValueButton";
import { CompactCardHeading } from "../../ui/CompactCardHeading";
import { DetailCard } from "../../ui/DetailCard";
import { DetailCardContent } from "../../ui/DetailCardContent";
import { DetailCardMetadata } from "../../ui/DetailCardMetadata";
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
    mode={mode}
  />;
  return <DetailCard
    className={`result-details${
      mode === "summary" ? " result-details--summary" : ""
    }`}
    style={style}
  >
    {href === undefined ? (
      <DetailCardContent className="result-details__summary">
        {summary}
      </DetailCardContent>
    ) : (
      <a
        className="detail-card-content result-details__link"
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
        <ResultAdditionalFacts facts={facts} />
      </InlineDisclosure>
    )}
    {children}
  </DetailCard>;
}

function ResultSummaryContent({
  reference,
  facts,
  mode
}: Readonly<{
  reference: AnalysisResultRef;
  facts?: ResultProvenance;
  mode: "summary" | "detail";
}>) {
  const copy = mode === "detail" ? "when-compacted" : "never";
  return <>
    <ResultSchemaIdentity
      mode={mode}
      value={facts?.resultSchemaId}
    />
    <DetailCardMetadata className="result-details__reference">
      <OpaqueIdentifier
        value={reference}
        label="result reference"
        copy={copy}
      />
    </DetailCardMetadata>
    {facts === undefined ? null : (
      <DetailCardMetadata className="result-details__metadata">
        <OpaqueIdentifier
          value={facts.providerRef}
          label="provider reference"
          copy={copy}
        />
        <span className="result-details__size">
          <span aria-hidden="true">·</span>{" "}
          {formatByteCount(facts.resultByteLength)}
        </span>
      </DetailCardMetadata>
    )}
  </>;
}

function ResultSchemaIdentity({
  mode,
  value
}: Readonly<{
  mode: "summary" | "detail";
  value: string | undefined;
}>) {
  const displayedValue = value ?? "Result";
  if (mode === "summary") {
    return <CompactCardHeading title={displayedValue}>
      {value === undefined ? displayedValue : (
        <OpaqueIdentifier
          value={value}
          label="Result schema ID"
          copy="never"
        />
      )}
    </CompactCardHeading>;
  }
  return <div className="result-details__schema-identity">
    <strong>{value === undefined ? displayedValue : (
      <OpaqueIdentifier
        value={value}
        label="Result schema ID"
        copy="never"
      />
    )}</strong>
    {value === undefined ? null : (
      <CopyValueButton value={value} label="Result schema ID" />
    )}
  </div>;
}

function ResultAdditionalFacts({
  facts
}: Readonly<{
  facts: ResultProvenance;
}>) {
  return <DetailFacts>
    <dt>Execution attempt</dt>
    <dd><OpaqueIdentifier
      value={facts.executionAttemptRef}
      label="execution attempt reference"
      copy="when-compacted"
    /></dd>
    <dt>Created</dt>
    <dd><RelativeTime timestamp={facts.createdAt} /></dd>
    <dt>SHA-256</dt>
    <dd><OpaqueIdentifier
      value={facts.resultFingerprint}
      label="result SHA-256"
      copy="when-compacted"
    /></dd>
  </DetailFacts>;
}
