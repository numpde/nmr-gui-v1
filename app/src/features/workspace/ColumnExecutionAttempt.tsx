import { PROVIDER_CONDITION_CATALOG } from "../../api/provider-condition-catalog";
import { NO_PROVIDER_CONDITION_MESSAGE } from "./provider-condition-presentation";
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
import { stateDisplay } from "./state-display";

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
      className="column-execution-attempt"
      data-execution-attempt-state={attempt.state}
      style={providerIdentityColor(attempt.providerRef, identityColorKey)}
    >
      <DetailCardContent>
        <DetailCardHeader>
          <strong><StatusDisplay {...stateDisplay(attempt.state)} /></strong>
        </DetailCardHeader>
        <DetailFacts>
          <dt>Provider</dt>
          <dd>
            <ColumnOpaqueIdentifier
              value={attempt.providerRef}
              label="Provider reference"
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
                  text={attempt.providerFailure.message}
                  label={`failure message for ${attempt.executionAttemptRef}`}
                />
              </dd>
            </>
          ) : attempt.state === "in_progress" &&
              attempt.providerCondition !== null ? (
            <>
              <dt>Condition code</dt>
              <dd>{attempt.providerCondition.code}</dd>
              {explanation === undefined ? null : <>
                <dt>Provider condition</dt>
                <dd>{explanation.message}</dd>
                <dt>Next action</dt>
                <dd>{explanation.next_action}</dd>
              </>}
              <dt>{explanation === undefined ? "Progress updated" : "Condition accepted"}</dt>
              <dd>
                <RelativeTime
                  timestamp={attempt.providerCondition.observedAt}
                />
              </dd>
            </>
          ) : attempt.state === "in_progress" ? <>
            <dt>Provider condition</dt>
            <dd>{NO_PROVIDER_CONDITION_MESSAGE}</dd>
          </> : null}
          <dt>Updated</dt>
          <dd><RelativeTime timestamp={attempt.updatedAt} /></dd>
          <dt>Started</dt>
          <dd><RelativeTime timestamp={attempt.startedAt} /></dd>
          <dt>Reference</dt>
          <dd>
            <ColumnOpaqueIdentifier
              value={attempt.executionAttemptRef}
              label="Execution attempt reference"
            />
          </dd>
        </DetailFacts>
      </DetailCardContent>
    </DetailCard>
  );
}
