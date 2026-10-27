import { DetailFacts } from "../../ui/DetailFacts";
import { ColumnOpaqueIdentifier } from "./ColumnOpaqueIdentifier";
import { METADATA_LABELS, RESOURCE_LABELS } from "../../ui/resource-presentation";

export function ColumnJobRecoveryFacts({ jobRef, context }: Readonly<{
  jobRef: string;
  context: Readonly<{ apiOrigin: string; projectRef: string; principalRef: string }> | null;
}>) {
  return <DetailFacts>
    <dt>{RESOURCE_LABELS.job}</dt><dd><ColumnOpaqueIdentifier label="Recovery Job" value={jobRef} /></dd>
    {context === null ? null : <>
      <dt>{METADATA_LABELS.apiOrigin}</dt><dd>{context.apiOrigin}</dd>
      <dt>{RESOURCE_LABELS.project}</dt><dd><ColumnOpaqueIdentifier label={METADATA_LABELS.recoveryProject} value={context.projectRef} /></dd>
      <dt>{METADATA_LABELS.signedBy}</dt><dd><ColumnOpaqueIdentifier label={METADATA_LABELS.recoveryUser} value={context.principalRef} /></dd>
    </>}
  </DetailFacts>;
}
