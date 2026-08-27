import type { AnalysisResultRef } from "../../api/analysis-result-ref";
import type { JobAnalysisResultReadSuccess } from "../../api/job-analysis-result-read";
import { OpaqueIdentifier } from "../../ui/OpaqueIdentifier";
import { formatByteCount } from "../../ui/format-byte-count";
import { RelativeTime } from "../RelativeTime";

type ResultProvenance = Pick<
  JobAnalysisResultReadSuccess,
  | "providerRef"
  | "executionAttemptRef"
  | "createdAt"
  | "resultSchemaId"
  | "resultByteLength"
  | "resultFingerprint"
>;

export function ResultProvenanceFacts({
  reference,
  facts,
  className
}: Readonly<{
  reference: AnalysisResultRef;
  facts?: ResultProvenance;
  className?: string;
}>) {
  return (
    <dl className={className}>
      <dt>Reference</dt>
      <dd>
        <OpaqueIdentifier
          value={reference}
          label="Result reference"
        />
      </dd>
      {facts === undefined ? null : (
        <>
          <dt>Provider</dt>
          <dd>
            <OpaqueIdentifier
              value={facts.providerRef}
              label="Provider reference"
            />
          </dd>
          <dt>Execution attempt</dt>
          <dd>
            <OpaqueIdentifier
              value={facts.executionAttemptRef}
              label="Execution attempt reference"
            />
          </dd>
          <dt>Created</dt>
          <dd><RelativeTime timestamp={facts.createdAt} /></dd>
          <dt>Schema</dt>
          <dd>
            <OpaqueIdentifier
              value={facts.resultSchemaId}
              label="Result schema reference"
              copy="never"
            />
          </dd>
          <dt>Size</dt>
          <dd>{formatByteCount(facts.resultByteLength)}</dd>
          <dt>SHA-256</dt>
          <dd>
            <OpaqueIdentifier
              value={facts.resultFingerprint}
              label="Result fingerprint"
            />
          </dd>
        </>
      )}
    </dl>
  );
}
