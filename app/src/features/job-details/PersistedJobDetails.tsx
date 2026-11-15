import type { CSSProperties, ReactNode } from "react";

import { ProgressiveFacts } from "../../ui/ProgressiveFacts";
import { OpaqueIdentifier } from "../../ui/OpaqueIdentifier";
import { JobDetailsCards } from "./JobDetailsCards";
import { JobSummaryFacts, type JobSummary } from "./JobSummaryFacts";
import { METADATA_LABELS, RESOURCE_LABELS, REFERENCE_LABELS } from "../../ui/resource-presentation";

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
    reference={{ value: facts.jobRef, label: REFERENCE_LABELS.job }}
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
    { label: RESOURCE_LABELS.project, value: facts.projectRef, identifierLabel: REFERENCE_LABELS.project },
    { label: METADATA_LABELS.submitter, value: facts.submitterRef, identifierLabel: "Submitter reference" },
    { label: METADATA_LABELS.operation, value: facts.operationRef, identifierLabel: REFERENCE_LABELS.operation },
    { label: METADATA_LABELS.requestFingerprint, value: facts.requestFingerprint, identifierLabel: METADATA_LABELS.requestFingerprint },
    { label: "Input fingerprint", value: facts.specificationFingerprint, identifierLabel: METADATA_LABELS.specificationFingerprint }
  ];
  return <ProgressiveFacts key={facts.jobRef} label="Additional Job details" facts={entries.map(entry => ({
    label: entry.label,
    value: <OpaqueIdentifier value={entry.value} label={entry.identifierLabel} copy="always" />
  }))} />;
}
