import type {
  ExecutionAttemptListItem
} from "../../api/job-execution-attempt-list";
import { StatusDisplay } from "../../ui/StatusDisplay";
import { RelativeTime } from "../RelativeTime";
import { ColumnOpaqueIdentifier } from "./ColumnOpaqueIdentifier";
import { providerIdentityHue } from "./provider-identity-color";
import { stateDisplay } from "./state-display";

export function ColumnExecutionAttempt({
  attempt
}: Readonly<{ attempt: ExecutionAttemptListItem }>) {
  return (
    <article
      className="column-workspace__item column-execution-attempt column-provider-identity"
      data-execution-attempt-state={attempt.state}
      data-provider-hue={providerIdentityHue(attempt.providerRef)}
    >
      <strong><StatusDisplay {...stateDisplay(attempt.state)} /></strong>
      <dl className="column-workspace__facts">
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
            <dd className="column-execution-attempt__failure">{
              attempt.providerFailure.message
            }</dd>
          </>
        ) : attempt.state === "in_progress" &&
            attempt.providerCondition !== null ? (
          <>
            <dt>Condition code</dt>
            <dd>{attempt.providerCondition.code}</dd>
            <dt>Progress updated</dt>
            <dd>
              <RelativeTime timestamp={attempt.providerCondition.observedAt} />
            </dd>
          </>
        ) : null}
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
      </dl>
    </article>
  );
}
