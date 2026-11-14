import { ReferenceLabel } from "../../ui/ReferenceLabel";
import type { JobSnapshot } from "../../api/job-snapshot";
import { DetailFacts } from "../../ui/DetailFacts";
import { OpaqueIdentifier } from "../../ui/OpaqueIdentifier";
import { StatusDisplay } from "../../ui/StatusDisplay";
import { RelativeTime } from "../RelativeTime";
import { jobStateDisplay } from "./job-state-display";
import { METADATA_LABELS, REFERENCE_LABELS, RESOURCE_LABELS } from "../../ui/resource-presentation";

export type JobSummary = Pick<
  JobSnapshot,
  "state" | "analysisKindRef" | "jobRef" | "createdAt"
>;

export function JobSummaryFacts({
  facts
}: Readonly<{
  facts: JobSummary;
}>) {
  return (
    <DetailFacts>
      <dt><ReferenceLabel /></dt>
      <dd>
        <OpaqueIdentifier
          value={facts.jobRef}
          label={REFERENCE_LABELS.job}
          copy="always"
        />
      </dd>
      <dt>{METADATA_LABELS.state}</dt>
      <dd><StatusDisplay {...jobStateDisplay(facts.state)} /></dd>
      <dt>{RESOURCE_LABELS.analysis}</dt>
      <dd>
        <OpaqueIdentifier
          value={facts.analysisKindRef}
          label={REFERENCE_LABELS.analysisKind}
          copy="always"
        />
      </dd>
      <dt>{METADATA_LABELS.created}</dt>
      <dd><RelativeTime timestamp={facts.createdAt} /></dd>
    </DetailFacts>
  );
}
