import type { CSSProperties, ReactNode } from "react";

import { DetailCard } from "../../ui/DetailCard";
import { DetailCardContent } from "../../ui/DetailCardContent";
import { DetailFacts } from "../../ui/DetailFacts";
import { InlineDisclosure } from "../../ui/InlineDisclosure";
import { OpaqueIdentifier } from "../../ui/OpaqueIdentifier";
import { JobSummaryFacts, type JobSummary } from "./JobSummaryFacts";
import "./persisted-job-details.css";

export function PersistedJobDetails({
  facts,
  description,
  analysisInput,
  style
}: Readonly<{
  facts: PersistedJobFacts;
  description: ReactNode;
  analysisInput: ReactNode;
  style?: CSSProperties;
}>) {
  return <>
    <DetailCard
      className="persisted-job-details__summary"
      style={style}
    >
      <DetailCardContent className="persisted-job-details__summary-content">
        {description}
        <div className="persisted-job-details__fact-group">
          <JobSummaryFacts
            facts={facts}
          />
          <AdditionalJobFacts facts={facts} />
        </div>
      </DetailCardContent>
    </DetailCard>
    <DetailCard
      as="section"
      className="persisted-job-details__analysis-input"
      style={style}
      aria-label="Analysis input"
    >
      <DetailCardContent>{analysisInput}</DetailCardContent>
    </DetailCard>
  </>;
}

type PersistedJobFacts = JobSummary & Readonly<{
  projectRef: string;
  submitterRef: string;
  operationRef: string;
  requestFingerprint: string;
  specificationFingerprint: string;
}>;

function AdditionalJobFacts({ facts }: Readonly<{ facts: PersistedJobFacts }>) {
  return <InlineDisclosure label="Additional Job details">
    <DetailFacts>
      <JobFact
        label="Project"
        value={facts.projectRef}
        identifierLabel="Project reference"
      />
      <JobFact
        label="Submitter"
        value={facts.submitterRef}
        identifierLabel="Submitter reference"
      />
      <JobFact
        label="Operation"
        value={facts.operationRef}
        identifierLabel="Operation reference"
      />
      <JobFact
        label="Request fingerprint"
        value={facts.requestFingerprint}
        identifierLabel="Request fingerprint"
      />
      <JobFact
        label="Input fingerprint"
        value={facts.specificationFingerprint}
        identifierLabel="Specification fingerprint"
      />
    </DetailFacts>
  </InlineDisclosure>;
}

function JobFact({
  label,
  value,
  identifierLabel
}: Readonly<{
  label: string;
  value: string;
  identifierLabel: string;
}>) {
  return <>
    <dt>{label}</dt>
    <dd>
      <OpaqueIdentifier
        value={value}
        label={identifierLabel}
        copy="when-compacted"
      />
    </dd>
  </>;
}
