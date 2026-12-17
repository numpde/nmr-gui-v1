import { PROVIDER_CONDITION_CATALOG } from "../../api/provider-condition-catalog";
import type {
  ExecutionAttemptListItem
} from "../../api/job-execution-attempt-list";
import { DetailCard } from "../../ui/DetailCard";
import { DetailCardContent } from "../../ui/DetailCardContent";
import { DetailCardHeader } from "../../ui/DetailCardHeader";
import { DetailFacts } from "../../ui/DetailFacts";
import { providerIdentityColor } from "../../ui/identity-color";
import { StatusDisplay } from "../../ui/StatusDisplay";
import { RelativeTime } from "../RelativeTime";
import { ColumnOpaqueIdentifier } from "./ColumnOpaqueIdentifier";
import { ProgressiveText } from "./ProgressiveText";
import { stateDisplay } from "../../ui/state-display";
import { METADATA_LABELS, REFERENCE_LABELS, RESOURCE_LABELS } from "../../ui/resource-presentation";

// Absence is a limit on API evidence, not evidence of provider health or work.
/**
 * @displayWhen An in-progress Attempt has no providerCondition accepted by the API.
 * @evidence A missing condition records absence of API evidence and does not establish provider health or continued computation.
 */
export const NO_PROVIDER_CONDITION_MESSAGE =
  "We can’t confirm whether this run is still progressing. If it stays unchanged longer than expected, contact the provider operator and include this Attempt reference.";

export function ColumnExecutionAttempt({
  attempt,
  identityColorKey
}: Readonly<{
  attempt: ExecutionAttemptListItem;
  identityColorKey: number;
}>) {
  const explanation = attempt.state === "in_progress" && attempt.providerCondition !== null
    ? PROVIDER_CONDITION_CATALOG.get(attempt.providerCondition.code) : undefined;
  return (
    <DetailCard
      reference={{ value: attempt.executionAttemptRef, label: "Execution attempt reference" }}
      className="column-execution-attempt"
      data-execution-attempt-state={attempt.state}
      style={providerIdentityColor(attempt.providerRef, identityColorKey)}
    >
      <DetailCardContent>
        <DetailCardHeader>
          <strong><StatusDisplay {...stateDisplay(attempt.state)} /></strong>
        </DetailCardHeader>
        <DetailFacts>
          <dt>{RESOURCE_LABELS.provider}</dt>
          <dd>
            <ColumnOpaqueIdentifier
              value={attempt.providerRef}
              label={REFERENCE_LABELS.provider}
            />
          </dd>
          {attempt.state === "failed" ? (
            <>
              <dt>Failure code</dt>
              <dd>{attempt.providerFailure.code}</dd>
              <dt className="column-execution-attempt__failure-label">
                Failure message
              </dt>
              <dd className="column-execution-attempt__failure">
                <ProgressiveText
                  presentation="failure"
                  text={attempt.providerFailure.message}
                  label={`failure message for ${attempt.executionAttemptRef}`}
                />
                <p>
                  For help, contact the provider with the execution attempt reference.
                  Select # on this card to show it.
                </p>
                {attempt.providerFailure.details && (
                  <details>
                    <summary>Provider details</summary>
                    <ProgressiveText
                      text={attempt.providerFailure.details}
                      label={`provider details for ${attempt.executionAttemptRef}`}
                    />
                  </details>
                )}
              </dd>
            </>
          ) : attempt.state === "in_progress" &&
              attempt.providerCondition !== null ? (
            <>
              <dt>Condition code</dt>
              <dd>{attempt.providerCondition.code}</dd>
              {explanation === undefined ? null : <>
                <dt>Condition</dt>
                <dd>{explanation.message}</dd>
                <dt>{METADATA_LABELS.nextAction}</dt>
                <dd>{explanation.next_action}</dd>
              </>}
              <dt>{explanation === undefined ? "Progress updated" : "Accepted"}</dt>
              <dd>
                <RelativeTime
                  timestamp={attempt.providerCondition.observedAt}
                />
              </dd>
            </>
          ) : attempt.state === "in_progress" ? <>
            <dt>Condition</dt>
            <dd>{NO_PROVIDER_CONDITION_MESSAGE}</dd>
          </> : null}
          <dt>{METADATA_LABELS.updated}</dt>
          <dd><RelativeTime timestamp={attempt.updatedAt} /></dd>
          <dt>{METADATA_LABELS.started}</dt>
          <dd><RelativeTime timestamp={attempt.startedAt} /></dd>
        </DetailFacts>
      </DetailCardContent>
    </DetailCard>
  );
}
