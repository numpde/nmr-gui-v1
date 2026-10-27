import { DetailCard } from "../../ui/DetailCard";
import { DetailCardContent } from "../../ui/DetailCardContent";
import { DetailCardHeader } from "../../ui/DetailCardHeader";
import { InlineDisclosure } from "../../ui/InlineDisclosure";
import { ColumnJobRecoveryFacts } from "./ColumnJobRecoveryFacts";
import type { JobProviderSelectionUncertaintyView } from "./job-provider-selection-panel-model";

export function ColumnProviderSelectionRecovery({ recovery, jobDisplayed }: Readonly<{
  recovery: JobProviderSelectionUncertaintyView | null;
  jobDisplayed: boolean;
}>) {
  if (recovery === null) return null;
  return <DetailCard>
    <DetailCardHeader>{jobDisplayed && recovery.canReconcile
      ? "Provider update unconfirmed" : "Previous Job’s provider update unconfirmed"}</DetailCardHeader>
    <DetailCardContent>
      <p role="alert">{recovery.message}</p>
      {recovery.latestReadFailure === null ? null : <p role="alert">
        Could not check the saved providers: {recovery.latestReadFailure}
      </p>}
      <p>{recovery.canReconcile
        ? jobDisplayed
          ? "Choose Load provider selection to read the Job’s current provider list before making another change."
          : "Select the Job shown in Details, then Load provider selection to check its saved providers before making another change."
        : "Open Details for the Job, API and Project needed to check the saved providers."}</p>
      <InlineDisclosure label="Provider recovery">
        <ColumnJobRecoveryFacts jobRef={recovery.jobRef} context={recovery.retainedContext} />
        {recovery.canReconcile ? null : <p>Use this API and a credential authorized for this Project, then select this Job and Load provider selection before making another change.</p>}
      </InlineDisclosure>
    </DetailCardContent>
  </DetailCard>;
}
