import { DetailCard } from "../../ui/DetailCard";
import { DetailCardContent } from "../../ui/DetailCardContent";
import { DetailCardHeader } from "../../ui/DetailCardHeader";
import { InlineDisclosure } from "../../ui/InlineDisclosure";
import { ColumnJobRecoveryFacts } from "./ColumnJobRecoveryFacts";
import type { JobProviderSelectionUncertaintyView } from "./job-provider-selection-panel-model";

/**
 * @displayWhen Provider recovery does not match the selected Job resource.
 * @evidence Provider readback matches API, Project and Job but permits any principal authorized to read it; a Jobs refresh can recheck a conflicting selection.
 */
const PROVIDER_RECOVERY_CONTEXT_MESSAGE = "Use this Job’s API and Project with any credential authorized to read it. Refresh Jobs, select the Job, then choose “Load provider selection”.";

export function ColumnProviderSelectionRecovery({ recovery, jobDisplayed }: Readonly<{
  recovery: JobProviderSelectionUncertaintyView | null;
  jobDisplayed: boolean;
}>) {
  if (recovery === null) return null;
  return <DetailCard reference={null}>
    <DetailCardHeader>{jobDisplayed && recovery.canReconcile
      ? "Provider update unconfirmed" : "Previous Job’s provider update unconfirmed"}</DetailCardHeader>
    <DetailCardContent>
      <p role="alert">{recovery.message}</p>
      {recovery.latestReadFailure === null ? null : <p role="alert">
        We couldn’t read the Job’s provider selection: {recovery.latestReadFailure}
      </p>}
      <p>{recovery.canReconcile
        ? jobDisplayed
          ? "Before changing providers again, choose “Load provider selection” and review the Job’s current list."
          : "Find the Job reference under “Provider recovery”, select that Job in Jobs, then choose “Load provider selection”."
        : "Open “Provider recovery” to see which Job this update belongs to and how to check its providers."}</p>
      <InlineDisclosure label="Provider recovery">
        <ColumnJobRecoveryFacts jobRef={recovery.jobRef} context={recovery.retainedContext} />
        {recovery.canReconcile ? null : <p>{PROVIDER_RECOVERY_CONTEXT_MESSAGE}</p>}
      </InlineDisclosure>
    </DetailCardContent>
  </DetailCard>;
}
