import { DetailFacts } from "../../ui/DetailFacts";
import { ColumnOpaqueIdentifier } from "./ColumnOpaqueIdentifier";

export function ColumnJobRecoveryFacts({ jobRef, context }: Readonly<{
  jobRef: string;
  context: Readonly<{ apiOrigin: string; projectRef: string; principalRef: string }> | null;
}>) {
  return <DetailFacts>
    <dt>Job</dt><dd><ColumnOpaqueIdentifier label="Recovery Job" value={jobRef} /></dd>
    {context === null ? null : <>
      <dt>API origin</dt><dd>{context.apiOrigin}</dd>
      <dt>Project</dt><dd><ColumnOpaqueIdentifier label="Recovery Project" value={context.projectRef} /></dd>
      <dt>Signed by</dt><dd><ColumnOpaqueIdentifier label="Recovery user" value={context.principalRef} /></dd>
    </>}
  </DetailFacts>;
}
