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
    copy={mode === "detail" ? "always" : "never"}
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
    <CompactCardHeading
      title={facts?.resultSchemaId ?? reference}
    >
      {facts?.resultSchemaId ?? <OpaqueIdentifier
        value={reference}
        label="result reference"
        copy={copy}
      />}
    </CompactCardHeading>
    {facts === undefined ? null : (
      <>
        <DetailCardMetadata className="result-details__reference">
          <OpaqueIdentifier
            value={reference}
            label="result reference"
            copy={copy}
          />
        </DetailCardMetadata>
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
    <dd><OpaqueIdentifier
      value={facts.executionAttemptRef}
      label="execution attempt reference"
      copy={copy}
    /></dd>
    <dt>Created</dt>
    <dd><RelativeTime timestamp={facts.createdAt} /></dd>
    <dt>SHA-256</dt>
    <dd><OpaqueIdentifier
      value={facts.resultFingerprint}
      label="result SHA-256"
      copy={copy}
    /></dd>
  </DetailFacts>;
}
