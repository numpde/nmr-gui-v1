import { StopOperationIcon, PauseOperationIcon } from "../../ui/OperationInterruptionButton";
import { SymbolButton } from "../../ui/SymbolButton";
import { useEffect, useRef, type RefObject } from "react";

import { OpaqueIdentifier } from "../../ui/OpaqueIdentifier";
import { PreviewFacts } from "./PreviewFacts";
import { useFocusOwnership } from "../focus-ownership";
import type {
  JobCancellationAttemptView,
  JobCancellationPanelModel,
  JobCancellationRetryBlockView,
  SelectedJobCancellationActionView
} from "./job-cancellation-panel-model";
import { CREDENTIAL_MESSAGES } from "./credential-presentation";
import { JOB_CANCELLATION_LABELS } from "./job-cancellation-presentation";
import { ACTION_LABELS } from "../../ui/action-presentation";
import { METADATA_LABELS, REFERENCE_LABELS, RESOURCE_LABELS } from "../../ui/resource-presentation";

/**
 * @displayWhen The user is deciding whether to confirm Job cancellation.
 * @evidence The cancellation contract is terminal and admits no new Attempts; existing Attempts may report progress or outcomes, and cancellation does not delete result resources.
 */
const CANCELLATION_EFFECTS_MESSAGE = "Once cancelled, this Job cannot be reopened or accept new runs. Existing runs may still continue and send updates; results already received are not deleted by cancellation.";

/**
 * @displayWhen The captured cancellation confirmation is no longer admissible.
 * @evidence Keep Job leaves confirmation without sending it; a fresh confirmation must pass current credential, Project, Job and snapshot checks.
 */
const CANCELLATION_CONFIRMATION_UNAVAILABLE_MESSAGE = "Cancellation can’t be confirmed right now. Choose “Keep Job”, check your credential and Project, refresh Jobs and select the Job you want to cancel. Then try again.";

export type JobCancellationPanelActions = Readonly<{
  onBegin: () => void;
  onKeep: () => boolean;
  onConfirm: () => void;
  onRetry: () => void;
  onCancelPreparation: () => boolean;
  onStopWaiting: () => void;
  onPauseRecovery: () => void;
  onAcceptObservedCancellation: () => boolean;
  onResumeRecovery: () => void;
  onDiscardRecovery: () => boolean;
}>;

export type JobCancellationPanelProps = Readonly<{
  blocked?: boolean;
  model: JobCancellationPanelModel;
  actions: JobCancellationPanelActions;
}>;

export function JobCancellationPanel({
  model,
  actions,
  blocked = false
}: JobCancellationPanelProps) {
  const panelGroupRef = useRef<HTMLDivElement>(null);
  const selectedActionRef = useRef<HTMLElement>(null);
  const focusOwned = useFocusOwnership(panelGroupRef);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const confirmButtonRef = useRef<HTMLButtonElement>(null);
  const nextActionRef = useRef<HTMLButtonElement>(null);
  const outcomeRef = useRef<HTMLDivElement>(null);
  const restoreCancelFocus = useRef(false);
  const previousKind = useRef<JobCancellationAttemptView["kind"] | null>(null);

  useEffect(() => {
    const priorKind = previousKind.current;
    previousKind.current = model.cancellation.kind;
    if (priorKind === model.cancellation.kind) return;
    if (!focusOwned.current) {
      restoreCancelFocus.current = false;
      return;
    }
    if (model.cancellation.kind === "confirming") {
      confirmButtonRef.current?.focus();
    } else if (
      model.cancellation.kind === "preparing" ||
      model.cancellation.kind === "running" ||
      model.cancellation.kind === "unconfirmed"
    ) {
      nextActionRef.current?.focus();
    } else if (
      model.cancellation.kind === "idle" &&
      restoreCancelFocus.current
    ) {
      restoreCancelFocus.current = false;
      cancelButtonRef.current?.focus();
    } else if (model.cancellation.kind === "rejected" || model.cancellation.kind === "invalid") {
      cancelButtonRef.current?.focus();
    } else {
      outcomeRef.current?.focus();
    }
  }, [model.cancellation.kind]);

  if (
    model.selectedAction.kind === "hidden" &&
    model.cancellation.kind === "idle"
  ) return null;

  return (
    <div ref={panelGroupRef} className="job-lifecycle-group">
      <SelectedAction
        view={model.selectedAction}
        sectionRef={selectedActionRef}
        cancelButtonRef={cancelButtonRef}
        onBegin={actions.onBegin}
        blocked={blocked}
      />
      <CancellationAttempt
        view={model.cancellation}
        blocked={blocked}
        confirmButtonRef={confirmButtonRef}
        nextActionRef={nextActionRef}
        outcomeRef={outcomeRef}
        onKeep={() => {
          if (actions.onKeep()) restoreCancelFocus.current = true;
        }}
        onConfirm={actions.onConfirm}
        onRetry={actions.onRetry}
        onCancelPreparation={() => {
          if (actions.onCancelPreparation()) {
            restoreCancelFocus.current = true;
          }
        }}
        onStopWaiting={actions.onStopWaiting}
        onPauseRecovery={actions.onPauseRecovery}
        onAcceptObservedCancellation={() => {
          if (actions.onAcceptObservedCancellation()) {
            selectedActionRef.current?.focus();
          }
        }}
        onResumeRecovery={actions.onResumeRecovery}
        onDiscardRecovery={() => {
          if (actions.onDiscardRecovery()) {
            restoreCancelFocus.current = true;
            selectedActionRef.current?.focus();
          }
        }}
      />
    </div>
  );
}

function SelectedAction({
  view,
  sectionRef,
  cancelButtonRef,
  onBegin,
  blocked
}: Readonly<{
  view: SelectedJobCancellationActionView;
  sectionRef: RefObject<HTMLElement>;
  cancelButtonRef: RefObject<HTMLButtonElement>;
  onBegin: () => void;
  blocked: boolean;
}>) {
  if (view.kind === "hidden") return null;
  return (
    <section
      ref={sectionRef}
      className="job-cancellation-panel"
      aria-label="Selected Job actions"
      tabIndex={-1}
    >
      {view.kind === "conflicted" ? (
        <>
          <p role="alert">{view.alertMessage}</p>
          <p role="status">{view.statusMessage}</p>
        </>
      ) : view.kind === "begin" ? (
          <SymbolButton
            label={JOB_CANCELLATION_LABELS.cancel}
            symbol={<StopOperationIcon />}
            className="secondary-button"
            disabled={blocked}
            ref={cancelButtonRef}
            busy={false}
            onClick={onBegin}
          />
      ) : view.kind === "retained" ||
          view.kind === "blocked-by-credential-import" ? (
        <p role="status">{view.message}</p>
      ) : view.kind === "blocked-by-attempt" ? (
        <p role="status">
          Resolve the cancellation for <strong>{view.relatedJobRef}</strong>
          {" "}below before cancelling this Job.
        </p>
      ) : null}
    </section>
  );
}

function CancellationAttempt({
  view,
  blocked,
  confirmButtonRef,
  nextActionRef,
  outcomeRef,
  onKeep,
  onConfirm,
  onRetry,
  onCancelPreparation,
  onStopWaiting,
  onPauseRecovery,
  onAcceptObservedCancellation,
  onResumeRecovery,
  onDiscardRecovery
}: Readonly<{
  view: JobCancellationAttemptView;
  blocked: boolean;
  confirmButtonRef: RefObject<HTMLButtonElement>;
  nextActionRef: RefObject<HTMLButtonElement>;
  outcomeRef: RefObject<HTMLDivElement>;
  onKeep: () => void;
  onConfirm: () => void;
  onRetry: () => void;
  onCancelPreparation: () => void;
  onStopWaiting: () => void;
  onPauseRecovery: () => void;
  onAcceptObservedCancellation: () => void;
  onResumeRecovery: () => void;
  onDiscardRecovery: () => void;
}>) {
  if (view.kind === "idle" || view.kind === "rejected" || view.kind === "invalid") return null;
  return (
    <section className="job-cancellation-panel" aria-label="Cancellation attempt">
      {view.kind === "confirming" ? (
        <div
          className="workflow-actions"
          role="group"
          aria-describedby="job-cancellation-confirmation-description"
        >
          <p id="job-cancellation-confirmation-description">
            {CANCELLATION_EFFECTS_MESSAGE}
          </p>
          <SymbolButton
            label={`Confirm cancellation for ${view.jobRef}`}
            symbol="✓"
            className="primary-button"
            ref={confirmButtonRef}
            disabled={blocked || !view.confirmationAllowed}
            busy={false}
            onClick={onConfirm}
          />
          {!view.confirmationAllowed ? (
            <p role="status">
              {CANCELLATION_CONFIRMATION_UNAVAILABLE_MESSAGE}
            </p>
          ) : null}
          <SymbolButton
            label="Keep Job"
            symbol="×"
            className="secondary-button"
            disabled={false}
            busy={false}
            onClick={onKeep}
          />
        </div>
      ) : view.kind === "preparing" ? (
        <div className="workflow-actions">
          <p role="status">{view.message}</p>
            <SymbolButton
              label={view.cancelLabel}
              symbol={<StopOperationIcon />}
              className="secondary-button"
              ref={nextActionRef}
              disabled={false}
              busy={false}
              onClick={onCancelPreparation}
            />
        </div>
      ) : view.kind === "running" ? (
        <div className="workflow-actions">
          <p role="status">{view.message}</p>
              <SymbolButton
                label={ACTION_LABELS.stopWaiting}
                symbol={<StopOperationIcon />}
                className="secondary-button"
                ref={nextActionRef}
                disabled={false}
                busy={false}
                onClick={onStopWaiting}
              />
        </div>
      ) : view.kind === "unconfirmed" ? (
        <div className="workflow-actions">
          <p role="alert">{view.message}</p>
                <SymbolButton
                  label={view.retry.label}
                  symbol="↻"
                  className="primary-button"
                  ref={view.retry.kind === "ready" ? nextActionRef : undefined}
                  disabled={blocked || view.retry.kind === "blocked"}
                  busy={false}
                  onClick={onRetry}
                />
          {view.retry.kind === "blocked" ? (
            <RetryBlock view={view.retry.reason} />
          ) : null}
                <SymbolButton
                  label={view.secondary.kind === "accept-observed"
                    ? "Accept observed cancellation"
                    : JOB_CANCELLATION_LABELS.pauseRecovery}
                  symbol={view.secondary.kind === "accept-observed" ? "✓" : <PauseOperationIcon />}
                  className="secondary-button"
                  ref={view.retry.kind === "blocked" ? nextActionRef : undefined}
                  disabled={false}
                  busy={false}
                  onClick={view.secondary.kind === "accept-observed"
                    ? onAcceptObservedCancellation
                    : onPauseRecovery}
                />
          {view.secondary.kind === "accept-observed" ? (
            <p role="status">{view.secondary.help}</p>
          ) : null}
        </div>
      ) : view.kind === "committed" ? (
        <div ref={outcomeRef} tabIndex={-1}>
          <PreviewFacts facts={[
            { label: RESOURCE_LABELS.job, value: <OpaqueIdentifier value={view.jobRef} label={REFERENCE_LABELS.job} /> },
            { label: METADATA_LABELS.state, value: view.state },
            { label: "HTTP status", value: view.httpStatus }
          ]} />
        </div>
      ) : view.kind === "not-tracked" ? (
        <div ref={outcomeRef} tabIndex={-1}>
          <p role="alert">{view.message}</p>
                    <SymbolButton
                      label={JOB_CANCELLATION_LABELS.resumeRecovery}
                      symbol="▶"
                      className="secondary-button"
                      disabled={view.resume.kind === "blocked"}
                      busy={false}
                      onClick={onResumeRecovery}
                    />
          {view.resume.kind === "blocked" &&
              view.resume.restoreApiOrigin !== null ? (
            <p role="status">{JOB_CANCELLATION_LABELS.restoreOrigin}<strong>{view.resume.restoreApiOrigin}</strong>
              {" "}to resume this cancellation.
            </p>
          ) : null}
          {view.resume.kind === "blocked" &&
              view.resume.restoreActorRef !== null ? (
            <p role="status">
              This cancellation was signed as
              {" "}<strong>{view.resume.restoreActorRef}</strong>. Import a
              credential for that principal to resume it.
            </p>
          ) : null}
          {view.resume.kind === "blocked" && view.resume.addingUser ? (
            <p role="status">
              Finish or cancel adding the credential to resume this cancellation.
            </p>
          ) : null}
                    <SymbolButton
                      label={JOB_CANCELLATION_LABELS.discardRecovery}
                      symbol="×"
                      className="secondary-button"
                      disabled={false}
                      busy={false}
                      onClick={onDiscardRecovery}
                    />
        </div>
      ) : null}
    </section>
  );
}

function RetryBlock({ view }: Readonly<{ view: JobCancellationRetryBlockView }>) {
  switch (view.kind) {
    case "api-origin":
      return <p role="status">{JOB_CANCELLATION_LABELS.restoreOrigin}<strong>{view.origin}</strong> before retrying this
        request.
      </p>;
    case "actor":
      return <p role="status">
        This cancellation was signed as <strong>{view.actorRef}</strong>.
        Import a credential for that principal to retry it.
      </p>;
    case "project":
      return <p role="status">{JOB_CANCELLATION_LABELS.restoreProject}<strong>{view.projectRef}</strong> before retrying this
        cancellation.
      </p>;
    case "credential-import":
      return <p role="status">{CREDENTIAL_MESSAGES.finishImportBeforeRetry}</p>;
    case "credential-not-ready":
      return <p role="status">
        Import the required signing credential under an HTTPS API origin before
        retrying.
      </p>;
  }
}
