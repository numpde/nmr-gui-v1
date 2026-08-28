import type { CSSProperties, ReactNode } from "react";

import { DetailFacts } from "../../ui/DetailFacts";
import { InlineDisclosure } from "../../ui/InlineDisclosure";
import { OpaqueIdentifier } from "../../ui/OpaqueIdentifier";
import { JobDetailsCards } from "./JobDetailsCards";
import { JobSummaryFacts, type JobSummary } from "./JobSummaryFacts";

export function PersistedJobDetails({
  facts,
  description,
  analysisInput,
  style
}: Readonly<{
  facts: PersistedJobFacts;
  description:
    | Readonly<{ kind: "read-only"; value: string }>
    | Readonly<{ kind: "editor"; content: ReactNode }>;
  analysisInput: ReactNode;
  style?: CSSProperties;
}>) {
  return <JobDetailsCards
    variant="persisted"
    {...(style === undefined ? {} : { style })}
    description={description.kind === "read-only"
      ? <p className="job-details-cards__read-only-description">
          {description.value}
        </p>
      : description.content}
    facts={<>
      <JobSummaryFacts facts={facts} />
      <AdditionalJobFacts facts={facts} />
    </>}
    analysisInput={analysisInput}
  />;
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
