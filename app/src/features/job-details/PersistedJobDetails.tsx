import type { CSSProperties, ReactNode } from "react";

import { ProgressiveFacts } from "../../ui/ProgressiveFacts";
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
  const entries = [
    { label: "Project", value: facts.projectRef, identifierLabel: "Project reference" },
    { label: "Submitter", value: facts.submitterRef, identifierLabel: "Submitter reference" },
    { label: "Operation", value: facts.operationRef, identifierLabel: "Operation reference" },
    { label: "Request fingerprint", value: facts.requestFingerprint, identifierLabel: "Request fingerprint" },
    { label: "Input fingerprint", value: facts.specificationFingerprint, identifierLabel: "Specification fingerprint" }
  ];
  return <ProgressiveFacts key={facts.jobRef} label="Additional Job details" facts={entries.map(entry => ({
    label: entry.label,
    value: <OpaqueIdentifier value={entry.value} label={entry.identifierLabel} copy="when-compacted" />
  }))} />;
}
