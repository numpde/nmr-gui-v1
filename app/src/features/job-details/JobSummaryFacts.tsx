import type { JobSnapshot } from "../../api/job-snapshot";
import { OpaqueIdentifier } from "../../ui/OpaqueIdentifier";
import { StatusDisplay } from "../../ui/StatusDisplay";
import { RelativeTime } from "../RelativeTime";
import { jobStateDisplay } from "./job-state-display";

export type JobSummary = Pick<
  JobSnapshot,
  "state" | "analysisKindRef" | "jobRef" | "createdAt"
>;

export function JobSummaryFacts({
  facts,
  className
}: Readonly<{
  facts: JobSummary;
  className?: string;
}>) {
  return (
    <dl className={className}>
      <dt>State</dt>
      <dd><StatusDisplay {...jobStateDisplay(facts.state)} /></dd>
      <dt>Analysis</dt>
      <dd>
        <OpaqueIdentifier
          value={facts.analysisKindRef}
          label="Analysis kind reference"
          copy="when-compacted"
        />
      </dd>
      <dt>Reference</dt>
      <dd>
        <OpaqueIdentifier
          value={facts.jobRef}
          label="Job reference"
          copy="when-compacted"
        />
      </dd>
      <dt>Created</dt>
      <dd><RelativeTime timestamp={facts.createdAt} /></dd>
    </dl>
  );
}
