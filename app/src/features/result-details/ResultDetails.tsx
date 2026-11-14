import { ReferenceLabel } from "../../ui/ReferenceLabel";
import type { CSSProperties, ReactNode } from "react";

import type { AnalysisResultRef } from "../../api/analysis-result-ref";
import type { JobAnalysisResultReadSuccess } from "../../api/job-analysis-result-read";
import { CopyValueButton } from "../../ui/CopyValueButton";
import { CompactCardHeading } from "../../ui/CompactCardHeading";
import { DetailCard } from "../../ui/DetailCard";
import { DetailCardContent } from "../../ui/DetailCardContent";
import { DetailCardHeader } from "../../ui/DetailCardHeader";
import { DetailFactList, DetailFacts } from "../../ui/DetailFacts";
import { formatByteCount } from "../../ui/format-byte-count";
import { InlineDisclosure } from "../../ui/InlineDisclosure";
import { OpaqueIdentifier } from "../../ui/OpaqueIdentifier";
import { RelativeTime } from "../RelativeTime";
import "./result-details.css";
import { METADATA_LABELS, REFERENCE_LABELS, RESOURCE_LABELS } from "../../ui/resource-presentation";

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
    {mode === "summary" ? (
      <DetailFactList className="result-details__reference-fact">
        <ResultReferenceFactRow reference={reference} label={REFERENCE_LABELS.result} />
      </DetailFactList>
    ) : null}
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
  const schema = <ResultSchemaIdentity
    mode={mode}
    value={facts?.resultSchemaId}
  />;
  if (mode === "summary") {
    return <>
      {schema}
      {facts === undefined ? null : (
        <DetailFactList className="result-details__context-facts">
          <ResultContextFactRows facts={facts} copy="never" abbreviate={false} />
        </DetailFactList>
      )}
    </>;
  }
  return <>
    {schema}
    <DetailFacts>
      <ResultReferenceFactRow reference={reference} />
      {facts === undefined ? null : (
        <ResultContextFactRows facts={facts} copy="always" />
      )}
    </DetailFacts>
  </>;
}

function ResultReferenceFactRow({
  reference,
  label = REFERENCE_LABELS.resultValue
}: Readonly<{
  reference: AnalysisResultRef;
  label?: string;
}>) {
  return <>
    <dt><ReferenceLabel /></dt>
    <dd>
      <OpaqueIdentifier
        value={reference}
        label={label}
      />
    </dd>
  </>;
}

function ResultContextFactRows({
  facts,
  copy,
  abbreviate = true
}: Readonly<{
  facts: ResultProvenance;
  copy: "never" | "always";
  abbreviate?: boolean;
}>) {
  return <>
    <dt>{RESOURCE_LABELS.provider}</dt>
    <dd>
      <OpaqueIdentifier
        value={facts.providerRef}
        label="provider reference"
        copy={copy}
        abbreviate={abbreviate}
      />
    </dd>
    <dt>{METADATA_LABELS.size}</dt>
    <dd>{formatByteCount(facts.resultByteLength)}</dd>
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
    return <DetailCardHeader>
      <CompactCardHeading title={displayedValue}>
        {displayedValue}
      </CompactCardHeading>
    </DetailCardHeader>;
  }
  return <DetailCardHeader>
    <span className="result-details__schema-heading">
      <strong title={value}>{displayedValue}</strong>
      {value === undefined ? null : (
        <CopyValueButton value={value} label="Result schema ID" />
      )}
    </span>
  </DetailCardHeader>;
}

function ResultAdditionalFacts({
  facts
}: Readonly<{
  facts: ResultProvenance;
}>) {
  return <DetailFacts>
    <dt>Attempt</dt>
    <dd><OpaqueIdentifier
      value={facts.executionAttemptRef}
      label={REFERENCE_LABELS.attemptValue}
      copy="always"
    /></dd>
    <dt>{METADATA_LABELS.created}</dt>
    <dd><RelativeTime timestamp={facts.createdAt} /></dd>
    <dt>{METADATA_LABELS.sha256}</dt>
    <dd><OpaqueIdentifier
      value={facts.resultFingerprint}
      label={REFERENCE_LABELS.resultHashValue}
      copy="always"
    /></dd>
  </DetailFacts>;
}
