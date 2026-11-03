import { ResourceRefreshButton } from "./ResourceRefreshButton";
import { workspaceMemberId } from "./workspace-member-id";
import { ColumnUploadSubmissionCard } from "./ColumnUploadSubmissionCard";
import { sameUploadResource, sameUploadTarget } from "./selected-upload-state";
import { uploadDeletionIsBlocked, uploadDescriptionBlocksRead } from "./upload-operation-admission";
import { ColumnUploadDeletion, ColumnUploadDeletionAction } from "./ColumnUploadDeletion";
import { ColumnUploadDownload, ColumnUploadDownloadAction } from "./ColumnUploadDownload";
import { ColumnUploadDescription, ColumnUploadDescriptionRecovery } from "./ColumnUploadDescription";
import { ColumnUploadDetails } from "./ColumnUploadDetails";
import { uploadDeletionTargets, uploadDeletionIsActive } from "./upload-deletion-state";
import { jobSelectionEditCanBegin, jobSelectionEditIsActive } from "./job-selection-edit";
import { ColumnJobMembershipFact } from "./ColumnJobMembershipFact";
import { ColumnJobUploadSet } from "./ColumnJobUploadSet";
import { ColumnUploadTransfer } from "./ColumnUploadTransfer";
import { ColumnRefreshButton, ColumnContinuationButton } from "./ColumnCollectionControls";
import { ProjectUsage } from "./ProjectUsage";
import { ColumnUploads } from "./ColumnUploads";
/** Renders live workspace facts in fixed-width columns without owning them. */
import {
  forwardRef,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState
} from "react";

import "./column-workspace.css";
import { DetailCard } from "../../ui/DetailCard";
import { DetailCardContent } from "../../ui/DetailCardContent";
import { DetailCardHeader } from "../../ui/DetailCardHeader";
import { StatusDisplay } from "../../ui/StatusDisplay";
import { DetailFacts } from "../../ui/DetailFacts";

import type { AnalysisResultListItem } from "../../api/job-analysis-result-list";
import {
  jobStateIsCancelled,
  nextJobAdmissionState
} from "../../api/job-state";
import { buildResultViewerHref } from "../result-viewer/result-viewer-route";
import { RelativeTime } from "../RelativeTime";
import {
  analysisKindItemsForScope,
  analysisKindPageTarget,
  analysisKindSelectionIsSettled,
  analysisKindRequestScope,
  scopedAnalysisKindSelectionTarget
} from "./analysis-kind-discovery-state";
import {
  analysisProviderDiscoveryScope,
  analysisProviderItemsAreCompleteForScope,
  analysisProviderPageTarget
} from "./analysis-provider-discovery-state";
import {
  analysisResultPageTarget,
  analysisResultItemsForScope,
  analysisResultRequestScope
} from "./analysis-result-state";
import { ColumnCredential } from "./ColumnCredential";
import { NotificationQueue } from "../../ui/NotificationQueue";
import { ColumnExecutionAttempt } from "./ColumnExecutionAttempt";
import {
  ColumnJobDetails,
  type ColumnJobDetailsTarget
} from "./ColumnJobDetails";
import { ColumnJobCard } from "./ColumnJobCard";
import { ResultDetails } from "../result-details/ResultDetails";
import { ColumnOpaqueIdentifier } from "./ColumnOpaqueIdentifier";
import { SymbolButton } from "../../ui/SymbolButton";
import { IdentityColorKeyControl } from "../../ui/IdentityColorKeyControl";
import { useGuiUpdateNotice } from "../../ui/GuiUpdateNotice";
import { PreferenceControlDock } from "../../ui/PreferenceControlDock";
import { ColumnCollectionState } from "./ColumnStateIndicator";
import { InteractiveCard } from "./InteractiveCard";
import { credentialImportIsOpen } from "./credential-import-workflow";
import type { CredentialImportViewHandle } from "./credential-import-view";
import {
  executionAttemptPageTarget,
  executionAttemptRequestScope,
  executionAttemptsForScope
} from "./execution-attempt-list-state";
import {
  jobListPageTarget,
  jobListRequestScope
} from "./job-list-state";
import { jobListReadAdmission } from "./job-list-read-admission";
import { selectedJobManualReadAction } from "./selected-job-manual-read-action";
import { projectPageTarget } from "./project-discovery-state";
import {
  analysisIdentityColor,
  projectIdentityColor,
  providerIdentityColor
} from "../../ui/identity-color";
import { useIdentityColorKey } from "../../ui/identity-color-preference";
import { ProviderInfo } from "./ProviderInfo";
import { sameAnalysisProviderRequestScope } from "./analysis-provider-request-scope";
import { jobRequestScope, sameJobRequestScope } from "./job-request-scope";
import { sameProjectRequestScope, type ProjectRequestScope } from "./project-request-scope";
import { selectedJobDetailReadIsRunningFor } from "./selected-job-state";
import { jobProviderSelectionEditIsActive } from "./job-provider-selection-workflow";
import {
  jobCancellationPanelProps,
  jobCreatePanelProps,
  jobDeletionBinding,
  jobProviderSelectionPanelProps,
  jobStateUpdateBinding,
  selectedJobDetailsPanelProps
} from "./job-panel-bindings";
import {
  columnJobProviderSelection,
  type ColumnJobProviderSelection,
  type ColumnProviderCard
} from "./column-job-provider-selection";
import { jobCreateHasUserDraft } from "./job-create-workflow";
import type { DescriptionDrafts } from "./use-description-draft";
import type { WorkspaceCommands, WorkspaceViewProps } from "./workspace-view";
import { FeatureErrorBoundary } from "../../ui/FeatureErrorBoundary";
import { InformationTooltip } from "./InformationTooltip";
import { WorkspaceColumnWidthControl } from "./WorkspaceColumnWidthControl";
import { WorkspaceColumnNavigationControl } from "./WorkspaceColumnNavigationControl";
import { ProgressiveText } from "./ProgressiveText";
import {
  workspaceColumnRevealTarget,
  type WorkspaceColumnNavigationIntent
} from "./workspace-column-navigation";
import {
  useWorkspaceColumnNavigationPreference
} from "../../ui/workspace-column-navigation-preference";
import {
  WORKSPACE_COLUMN_DEFINITIONS,
  type WorkspaceColumnId
} from "./workspace-column-definitions";
import { CREDENTIAL_MESSAGES } from "./credential-presentation";
import { JOB_DIRECTORY_LABELS, PROJECT_DIRECTORY_LABELS, PROVIDER_DIRECTORY_LABELS, RESULT_DIRECTORY_LABELS } from "./directory-presentation";
import { jobSelectionChoiceLabel } from "./job-selection-presentation";
import { APPLICATION_LABELS } from "../../ui/application-presentation";
import { METADATA_LABELS, REFERENCE_LABELS } from "../../ui/resource-presentation";
import { LOCAL_STATE_LABELS } from "../../ui/state-display";

const HORIZONTAL_PAN_ADMISSION_PX = 6;
const COLUMN_REVEAL_MINIMUM_DURATION_MS = 280;
const COLUMN_REVEAL_MAXIMUM_DURATION_MS = 700;
const COLUMN_REVEAL_DURATION_PER_PX = 0.3;

type HorizontalMotion =
  | Readonly<{
      kind: "pending-column-reveal";
      intent: WorkspaceColumnNavigationIntent;
    }>
  | Readonly<{
      kind: "column-reveal";
      viewport: HTMLElement;
      start: number;
      target: number;
      startedAt: number;
      duration: number;
    }>
  | {
      kind: "inertia";
      viewport: HTMLElement;
      velocity: number;
      previousFrameTime: number | null;
    };

export const ColumnWorkspaceView = forwardRef<
  CredentialImportViewHandle,
  WorkspaceViewProps
>(function ColumnWorkspaceView({ snapshot, commands }, ref) {
  const addCredentialButtonRef = useRef<HTMLButtonElement>(null);
  const [jobDetailsTarget, setJobDetailsTarget] =
    useState<ColumnJobDetailsTarget>("selected-job");
  const [jobCreateCardRequested, setJobCreateCardVisible] = useState(false);
  const jobCreateWorkflow = snapshot.jobCreate.workflow;
  const jobCreateCardVisible = jobCreateCardRequested ||
    (jobCreateWorkflow.tag === "editing"
      ? jobCreateHasUserDraft(jobCreateWorkflow)
      : jobCreateWorkflow.tag !== "committed" ||
        jobCreateWorkflow.jobRead.status !== "succeeded");
  const principalRef = snapshot.identity.credential?.principalRef ?? null;
  const preferenceScope = principalRef === null ? null : {
    apiOrigin: snapshot.apiOrigin,
    principalRef
  };
  const updateNotice = useGuiUpdateNotice(preferenceScope);
  const [
    identityColorKey,
    setIdentityColorKey,
    commitIdentityColorKey
  ] = useIdentityColorKey(preferenceScope);
  const [columnNavigationEnabled, setColumnNavigation] =
    useWorkspaceColumnNavigationPreference(preferenceScope);
  const workspaceViewportRef = useRef<HTMLElement>(null);
  const horizontalPan = useRef<{
    phase: "pending" | "panning";
    startClientX: number;
    startClientY: number;
    lastClientX: number;
    lastEventTime: number;
    pointerId: number;
    velocity: number;
  } | null>(null);
  const horizontalMotion = useRef<HorizontalMotion | null>(null);
  const horizontalMotionFrame = useRef<number | null>(null);
  const workspaceActivationWasNonPointer = useRef(false);
  const credentialImportOpen = credentialImportIsOpen(
    snapshot.identity.importWorkflow
  );

  const cancelHorizontalMotion = useCallback((): void => {
    horizontalMotion.current = null;
    if (horizontalMotionFrame.current !== null) {
      cancelAnimationFrame(horizontalMotionFrame.current);
      horizontalMotionFrame.current = null;
    }
  }, []);

  function setAutomaticColumnReveal(enabled: boolean): void {
    cancelHorizontalMotion();
    setColumnNavigation(enabled);
  }

  function revealRelevantColumn(
    intent: WorkspaceColumnNavigationIntent
  ): void {
    if (!columnNavigationEnabled || horizontalPan.current !== null) {
      cancelHorizontalMotion();
      return;
    }
    const activatedWithoutPointer = workspaceActivationWasNonPointer.current;
    workspaceActivationWasNonPointer.current = false;
    if (activatedWithoutPointer) {
      cancelHorizontalMotion();
      return;
    }
    startHorizontalMotion({ kind: "pending-column-reveal", intent });
  }

  useEffect(() => () => {
    cancelHorizontalMotion();
  }, [cancelHorizontalMotion]);

  useLayoutEffect(() => {
    setJobCreateCardVisible(false);
    setJobDetailsTarget("selected-job");
    const downstreamBodies = workspaceViewportRef.current?.querySelectorAll<
      HTMLElement
    >(
      '[data-workspace-column]:not([data-workspace-column="users"]) ' +
      ".column-workspace__body"
    );
    downstreamBodies?.forEach((body) => {
      body.scrollTop = 0;
    });
  }, [snapshot.identity.contextKey]);

  useLayoutEffect(() => {
    const workflow = snapshot.jobCreate.workflow;
    if (
      !jobCreateCardVisible ||
      workflow.tag !== "committed" ||
      workflow.jobRead.status !== "succeeded"
    ) return;
    setJobDetailsTarget("selected-job");
    setJobCreateCardVisible(false);
  }, [jobCreateCardVisible, snapshot.jobCreate.workflow]);

  useLayoutEffect(() => {
    if (!jobCreateCardVisible || jobDetailsTarget !== "job-create") return;
    const body = workspaceViewportRef.current?.querySelector<HTMLElement>(
      '[data-workspace-column="job-details"] .column-workspace__body'
    );
    if (body === undefined || body === null) return;
    body.scrollTop = 0;
    body.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="New Job description"]'
    )?.focus({ preventScroll: true });
  }, [jobCreateCardVisible, jobDetailsTarget]);

  function beginHorizontalPan(event: ReactPointerEvent<HTMLElement>): void {
    if (
      event.button !== 0 ||
      event.isPrimary === false
    ) return;
    cancelHorizontalMotion();
    if (horizontalPan.current?.phase === "panning") return;
    horizontalPan.current = null;
    if (event.pointerType !== "mouse") return;
    if (
      !(event.target instanceof Element) ||
      !event.target.hasAttribute("data-horizontal-pan-background")
    ) return;
    horizontalPan.current = {
      phase: "pending",
      startClientX: event.clientX,
      startClientY: event.clientY,
      lastClientX: event.clientX,
      lastEventTime: event.timeStamp,
      pointerId: event.pointerId,
      velocity: 0
    };
  }

  function recordWorkspaceActivationModality(
    event: ReactMouseEvent<HTMLElement>
  ): void {
    cancelHorizontalMotion();
    // A zero click count identifies activation without a pointing-device click.
    workspaceActivationWasNonPointer.current = event.detail === 0;
  }

  function continueHorizontalPan(event: ReactPointerEvent<HTMLElement>): void {
    const pan = horizontalPan.current;
    if (pan === null || pan.pointerId !== event.pointerId) return;
    if ((event.buttons & 1) === 0) {
      horizontalPan.current = null;
      return;
    }
    if (pan.phase === "pending") {
      const horizontalDistance = Math.abs(event.clientX - pan.startClientX);
      const verticalDistance = Math.abs(event.clientY - pan.startClientY);
      if (
        Math.max(horizontalDistance, verticalDistance) <
        HORIZONTAL_PAN_ADMISSION_PX
      ) return;
      if (horizontalDistance <= verticalDistance) {
        horizontalPan.current = null;
        return;
      }
      pan.phase = "panning";
      event.currentTarget.ownerDocument.getSelection()?.removeAllRanges();
      event.currentTarget.setPointerCapture(event.pointerId);
      event.currentTarget.dataset.panning = "true";
    }
    event.preventDefault();
    const previousScrollLeft = event.currentTarget.scrollLeft;
    event.currentTarget.scrollLeft += pan.lastClientX - event.clientX;
    const elapsed = Math.max(1, event.timeStamp - pan.lastEventTime);
    const instantaneousVelocity =
      (event.currentTarget.scrollLeft - previousScrollLeft) / elapsed;
    pan.velocity = Math.max(
      -2.5,
      Math.min(2.5, pan.velocity * 0.65 + instantaneousVelocity * 0.35)
    );
    pan.lastClientX = event.clientX;
    pan.lastEventTime = event.timeStamp;
  }

  function finishHorizontalPan(event: ReactPointerEvent<HTMLElement>): void {
    const pan = horizontalPan.current;
    if (pan === null || pan.pointerId !== event.pointerId) return;
    horizontalPan.current = null;
    if (pan.phase === "pending") return;
    delete event.currentTarget.dataset.panning;
    const releaseVelocity = pan.velocity * Math.pow(
      0.92,
      Math.max(0, event.timeStamp - pan.lastEventTime) / 16
    );
    startHorizontalInertia(event.currentTarget, releaseVelocity);
  }

  function cancelHorizontalPan(event: ReactPointerEvent<HTMLElement>): void {
    if (horizontalPan.current?.pointerId !== event.pointerId) return;
    const wasPanning = horizontalPan.current.phase === "panning";
    horizontalPan.current = null;
    if (wasPanning) delete event.currentTarget.dataset.panning;
  }

  function startHorizontalInertia(
    viewport: HTMLElement,
    initialVelocity: number
  ): void {
    if (Math.abs(initialVelocity) < 0.02) return;
    startHorizontalMotion({
      kind: "inertia",
      viewport,
      velocity: initialVelocity,
      previousFrameTime: null
    });
  }

  function startHorizontalMotion(motion: HorizontalMotion): void {
    cancelHorizontalMotion();
    horizontalMotion.current = motion;
    horizontalMotionFrame.current = requestAnimationFrame(
      advanceHorizontalMotion
    );
  }

  function finishHorizontalMotion(): void {
    horizontalMotion.current = null;
    horizontalMotionFrame.current = null;
  }

  function continueHorizontalMotion(): void {
    horizontalMotionFrame.current = requestAnimationFrame(
      advanceHorizontalMotion
    );
  }

  function advanceHorizontalMotion(frameTime: number): void {
    const motion = horizontalMotion.current;
    if (motion === null) {
      horizontalMotionFrame.current = null;
      return;
    }
    if (motion.kind === "pending-column-reveal") {
      const viewport = workspaceViewportRef.current;
      if (viewport === null) {
        finishHorizontalMotion();
        return;
      }
      const target = workspaceColumnRevealTarget(viewport, motion.intent);
      if (target === null) {
        finishHorizontalMotion();
        return;
      }
      const start = viewport.scrollLeft;
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
        viewport.scrollLeft = target;
        finishHorizontalMotion();
        return;
      }
      horizontalMotion.current = {
        kind: "column-reveal",
        viewport,
        start,
        target,
        startedAt: frameTime,
        duration: Math.min(
          COLUMN_REVEAL_MAXIMUM_DURATION_MS,
          COLUMN_REVEAL_MINIMUM_DURATION_MS +
            Math.abs(target - start) * COLUMN_REVEAL_DURATION_PER_PX
        )
      };
      continueHorizontalMotion();
      return;
    }
    if (motion.kind === "column-reveal") {
      const progress = Math.min(
        1,
        (frameTime - motion.startedAt) / motion.duration
      );
      const remaining = 1 - progress;
      const easedProgress = 1 - remaining * remaining * remaining;
      motion.viewport.scrollLeft = motion.start +
        (motion.target - motion.start) * easedProgress;
      if (progress === 1) {
        motion.viewport.scrollLeft = motion.target;
        finishHorizontalMotion();
        return;
      }
      continueHorizontalMotion();
      return;
    }

    const elapsed = motion.previousFrameTime === null
      ? 16
      : Math.min(32, frameTime - motion.previousFrameTime);
    motion.previousFrameTime = frameTime;
    const previousScrollLeft = motion.viewport.scrollLeft;
    motion.viewport.scrollLeft += motion.velocity * elapsed;
    motion.velocity *= Math.pow(0.92, elapsed / 16);
    if (
      Math.abs(motion.velocity) < 0.02 ||
      motion.viewport.scrollLeft === previousScrollLeft
    ) {
      finishHorizontalMotion();
      return;
    }
    continueHorizontalMotion();
  }

  return (
    <>
      <PreferenceControlDock apiOrigin={snapshot.apiOrigin}>
        {preferenceScope === null ? null : (
          <>
            <IdentityColorKeyControl
              value={identityColorKey}
              onChange={setIdentityColorKey}
              onCommit={commitIdentityColorKey}
            />
            <WorkspaceColumnWidthControl
              scope={preferenceScope}
              viewport={workspaceViewportRef}
              beforeWidthChange={cancelHorizontalMotion}
            />
            <WorkspaceColumnNavigationControl
              enabled={columnNavigationEnabled}
              onChange={setAutomaticColumnReveal}
            />
          </>
        )}
      </PreferenceControlDock>
      <main
        ref={workspaceViewportRef}
        tabIndex={-1}
        className="column-workspace-viewport"
        aria-label={APPLICATION_LABELS.workspace}
        onPointerDown={beginHorizontalPan}
        onPointerMove={continueHorizontalPan}
        onPointerUp={finishHorizontalPan}
        onPointerCancel={cancelHorizontalPan}
        onLostPointerCapture={cancelHorizontalPan}
        onClickCapture={recordWorkspaceActivationModality}
        onWheelCapture={cancelHorizontalMotion}
      >
        <div className="column-workspace" data-horizontal-pan-background>
          <WorkspaceColumn
            id="users"
            actions={(
              <SymbolButton
                ref={addCredentialButtonRef}
                label="Add credential"
                symbol="+"
                busy={false}
                disabled={
                  credentialImportOpen || snapshot.identity.credentialChangeLocked
                }
                onClick={commands.identity.beginReplacement}
              />
            )}
          >
            <ColumnCredential
              ref={ref}
              addButtonRef={addCredentialButtonRef}
              identity={snapshot.identity}
              identityColorKey={identityColorKey}
              commands={commands.identity}
              onProjectsRevealRequested={() => {
                revealRelevantColumn("user-selected");
              }}
              projectLoadUnavailable={snapshot.signingReadiness === "https-required"}
            />
          </WorkspaceColumn>
          <FeatureErrorBoundary
            failureMessage={CREDENTIAL_MESSAGES.deactivationEffects}
            label="Workspace columns"
          >
            <ColumnWorkspaceControls
              snapshot={snapshot}
              commands={commands}
              jobCreateCardVisible={jobCreateCardVisible}
              jobDetailsTarget={jobDetailsTarget}
              identityColorKey={identityColorKey}
              setJobCreateCardVisible={setJobCreateCardVisible}
              setJobDetailsTarget={setJobDetailsTarget}
              revealRelevantColumn={revealRelevantColumn}
            />
          </FeatureErrorBoundary>
        </div>
      </main>
      <NotificationQueue
        restorePageFocus={() => workspaceViewportRef.current?.focus()}
        queue={[...snapshot.notifications, ...updateNotice.queue]}
        dismiss={id => updateNotice.queue.some(item => item.id === id) ? updateNotice.dismiss() : commands.notifications.dismiss(id)}
      />
    </>
  );
});

function ColumnWorkspaceControls({
  snapshot,
  commands,
  jobCreateCardVisible,
  jobDetailsTarget,
  identityColorKey,
  setJobCreateCardVisible,
  setJobDetailsTarget,
  revealRelevantColumn
}: WorkspaceViewProps & Readonly<{
  jobDetailsTarget: ColumnJobDetailsTarget;
  jobCreateCardVisible: boolean;
  identityColorKey: number;
  setJobCreateCardVisible: (visible: boolean) => void;
  setJobDetailsTarget: (target: ColumnJobDetailsTarget) => void;
  revealRelevantColumn: (intent: WorkspaceColumnNavigationIntent) => void;
}>) {
  const descriptionDrafts = useRef<DescriptionDrafts>(new Map()).current;
  const [uploadFormOpen, setUploadFormOpen] = useState(false);
  const [uploadDraftScope, setUploadDraftScope] = useState<ProjectRequestScope>();
  const [uploadDetailsTarget, setUploadDetailsTarget] = useState<"selected" | "creation">("selected");
  const previousUploadTransfer = useRef(snapshot.uploadTransfer);
  const uploadCreationElement = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (uploadFormOpen && uploadDetailsTarget === "creation") {
      uploadCreationElement.current?.querySelector<HTMLInputElement>('input[type="file"]')?.focus({ preventScroll: true });
    }
  }, [uploadFormOpen, uploadDetailsTarget]);
  const uploadTransferStatus = snapshot.uploadTransfer.status;
  const uploadTransferActive = uploadTransferStatus === "running" || uploadTransferStatus === "recovery";
  useEffect(() => {
    if (uploadTransferStatus === "running" || uploadTransferStatus === "success") setUploadFormOpen(false);
  }, [uploadTransferStatus]);
  useEffect(() => {
    if (!uploadFormOpen && !uploadTransferActive && uploadTransferStatus === "idle") setUploadDetailsTarget("selected");
  }, [uploadFormOpen, uploadTransferActive, uploadTransferStatus]);
  const projectReadLocked = projectReadIsLocked(snapshot);
  const projectDiscovery = snapshot.projectScope.projectDiscovery;
  const projects = projectDiscovery.status === "idle"
    ? []
    : projectDiscovery.projects;
  const projectScope = snapshot.projectScope.currentScope;
  const uploadDraftScopeIsCurrent = uploadDraftScope !== undefined && projectScope !== undefined &&
    uploadDraftScope.apiOrigin === projectScope.apiOrigin && uploadDraftScope.principalRef === projectScope.principalRef &&
    uploadDraftScope.projectRef === projectScope.projectRef;
  const uploadDraftOwnerIsCurrent = uploadDraftScope !== undefined &&
    uploadDraftScope.apiOrigin === snapshot.apiOrigin && uploadDraftScope.principalRef === snapshot.identity.credential?.principalRef;
  useEffect(() => {
    setUploadDetailsTarget("selected");
  }, [projectScope?.apiOrigin, projectScope?.principalRef, projectScope?.credentialRevision, projectScope?.projectRef]);
  useEffect(() => {
    const transfer = snapshot.uploadTransfer;
    const previous = previousUploadTransfer.current;
    previousUploadTransfer.current = transfer;
    if ((previous.status !== "running" && previous.status !== "recovery") || transfer.status !== "success" || uploadDetailsTarget !== "creation" || projectScope === undefined ||
      !sameProjectRequestScope(transfer.scope, projectScope)) return;
    commands.selectedUpload.select({ scope: projectScope, uploadRef: transfer.upload.uploadRef });
    setUploadDetailsTarget("selected");
  }, [snapshot.uploadTransfer, uploadDetailsTarget, projectScope, commands.selectedUpload]);
  const analysisKindState = snapshot.projectScope.analysisKindDiscovery;
  const analysisKinds = projectScope === undefined
    ? []
    : analysisKindItemsForScope(analysisKindState, projectScope);
  const jobListState = snapshot.jobList.state;
  const jobListRead = jobListReadAdmission(
    jobListState,
    snapshot.jobScoped.descriptionUpdate,
    projectScope
  );
  const selectedJob = snapshot.jobScoped.selectedJob;
  const jobDescriptionRetention = selectedJob === undefined ? undefined : {
    drafts: descriptionDrafts,
    key: JSON.stringify(["job", selectedJob.target.scope.apiOrigin, selectedJob.target.scope.principalRef,
      selectedJob.target.scope.projectRef, selectedJob.target.selection])
  };
  const selectedJobScope = selectedJob === undefined
    ? undefined
    : jobRequestScope(
        selectedJob.target.scope,
        selectedJob.target.selection
      );
  const selectedJobRef = snapshot.jobScoped.selectedJob?.target.selection ?? null;
  const directoryJobs = snapshot.jobList.items;
  const providerScope = snapshot.analysisProvider.currentScope;
  const providerState = snapshot.analysisProvider.state;
  const jobScope = jobDetailsTarget === "selected-job"
    ? snapshot.jobScoped.currentJobScope
    : undefined;
  const manualReadStatus = snapshot.jobScoped.manualReadStatus;
  const detailRead = snapshot.jobScoped.selectedJobRead;
  const attemptState = snapshot.jobScoped.executionAttempts;
  const attempts = jobScope === undefined
    ? []
    : executionAttemptsForScope(attemptState, jobScope);
  const resultList = snapshot.jobScoped.analysisResults.list;
  const results = jobScope === undefined
    ? []
    : analysisResultItemsForScope(resultList, jobScope);
  const analysisStateScope = analysisKindRequestScope(analysisKindState);
  const analysisStateIsCurrent = projectScope !== undefined &&
    analysisStateScope !== undefined &&
    sameProjectRequestScope(analysisStateScope, projectScope);
  const jobStateScope = jobListRequestScope(jobListState);
  const jobStateIsCurrent = projectScope !== undefined &&
    jobStateScope !== undefined &&
    sameProjectRequestScope(jobStateScope, projectScope);
  const providerStateScope = analysisProviderDiscoveryScope(providerState);
  const providerStateIsCurrent = providerScope !== undefined &&
    providerStateScope !== undefined &&
    sameAnalysisProviderRequestScope(providerStateScope, providerScope);
  const providerDirectoryComplete = providerScope !== undefined &&
    analysisProviderItemsAreCompleteForScope(providerState, providerScope);
  const attemptStateScope = executionAttemptRequestScope(attemptState);
  const attemptStateIsCurrent = jobScope !== undefined &&
    attemptStateScope !== undefined &&
    sameJobRequestScope(attemptStateScope, jobScope);
  const resultListScope = analysisResultRequestScope(resultList);
  const resultListIsCurrent = jobScope !== undefined &&
    resultListScope !== undefined &&
    sameJobRequestScope(resultListScope, jobScope);
  const selectedJobIsCurrent = selectedJob !== undefined &&
    projectScope !== undefined &&
    sameProjectRequestScope(selectedJob.target.scope, projectScope);
  const displayedJob = jobScope !== undefined && selectedJobIsCurrent ? selectedJob : undefined;
  const selectedJobActionsAdmitted = selectedJobIsCurrent &&
    selectedJob.observation === "current";
  const selectedJobInputIsLoading = selectedJobIsCurrent &&
    selectedJobDetailReadIsRunningFor(detailRead, selectedJobScope);
  const projectsLoading = projectDiscovery.status === "running";
  const projectsContinuing = projectsLoading &&
    projectDiscovery.loadingCursor !== undefined;
  const projectContinuationAvailable = projectPageTarget(projectDiscovery) !==
    undefined;
  const analysesLoading = analysisKindState.status === "running" &&
    analysisStateIsCurrent;
  const analysesContinuing = analysesLoading &&
    analysisKindState.loadingCursor !== undefined;
  const analysisContinuationAvailable = analysisStateIsCurrent &&
    analysisKindPageTarget(analysisKindState) !== undefined;
  const providersLoading = providerState.status === "running" &&
    providerStateIsCurrent;
  const providersContinuing = providerState.status === "running" &&
    providerStateIsCurrent &&
    providerState.loadingCursor !== undefined;
  const providerContinuationAvailable = providerStateIsCurrent &&
    analysisProviderPageTarget(providerState) !== undefined;
  const jobsLoading = jobListState.status === "running" && jobStateIsCurrent;
  const jobsContinuing = jobsLoading &&
    jobListState.loadingCursor !== undefined;
  const jobContinuationAvailable = jobStateIsCurrent &&
    jobListPageTarget(jobListState) !== undefined;
  const attemptsLoading = attemptState.status === "running" &&
    attemptStateIsCurrent;
  const attemptsContinuing = attemptsLoading &&
    attemptState.loadingCursor !== undefined;
  const attemptContinuationAvailable = attemptStateIsCurrent &&
    executionAttemptPageTarget(attemptState) !== undefined;
  const resultsLoading = resultList.status === "running" && resultListIsCurrent;
  const resultsContinuing = resultsLoading &&
    resultList.loadingCursor !== undefined;
  const resultContinuationAvailable = resultListIsCurrent &&
    analysisResultPageTarget(resultList) !== undefined;
  const selectedJobDetailsReadAction = selectedJobManualReadAction(
    jobDetailsTarget === "selected-job" ? manualReadStatus : "unavailable",
    {
      blocked: !selectedJobActionsAdmitted,
      busy: jobDetailsTarget === "selected-job" && selectedJobInputIsLoading
    }
  );
  const attemptsRefreshAction = selectedJobManualReadAction(
    jobScope === undefined ? "unavailable" : manualReadStatus,
    {
      blocked: attemptsContinuing,
      busy: jobScope !== undefined && attemptsLoading && !attemptsContinuing
    }
  );
  const attemptsContinuationAction = selectedJobManualReadAction(
    attemptContinuationAvailable || attemptsContinuing
      ? manualReadStatus
      : "unavailable",
    { blocked: false, busy: attemptsContinuing }
  );
  const resultsRefreshAction = selectedJobManualReadAction(
    jobScope === undefined ? "unavailable" : manualReadStatus,
    {
      blocked: resultsContinuing,
      busy: jobScope !== undefined && resultsLoading && !resultsContinuing
    }
  );
  const resultsContinuationAction = selectedJobManualReadAction(
    resultContinuationAvailable || resultsContinuing
      ? manualReadStatus
      : "unavailable",
    { blocked: false, busy: resultsContinuing }
  );
  const jobCreatePanel = jobCreatePanelProps({ snapshot, commands });
  const jobCancellationPanel = jobCancellationPanelProps({
    snapshot,
    commands
  });
  const jobDeletion = jobDeletionBinding({ snapshot, commands });
  const stateUpdate = jobStateUpdateBinding({ snapshot, commands });
  const retainedSelectedJob = jobDetailsTarget === "selected-job" &&
      selectedJobIsCurrent &&
      selectedJob?.observation === "retained"
    ? selectedJob
    : undefined;
  const retainedDesiredState = retainedSelectedJob === undefined
    ? undefined
    : nextJobAdmissionState(retainedSelectedJob.snapshot.state);
  const blockedDeletionCandidate = retainedSelectedJob !== undefined &&
      jobStateIsCancelled(retainedSelectedJob.snapshot.state)
    ? retainedSelectedJob
    : undefined;
  const jobCreateMode = jobCreatePanel.model.mode;
  const createdJob = jobCreateMode.kind === "committed"
    ? jobCreateMode.result
    : undefined;
  const jobs = jobCreateCardVisible && createdJob !== undefined
    ? directoryJobs.filter((job) => job.jobRef !== createdJob.jobRef)
    : directoryJobs;
  const createdJobRead = jobDetailsTarget === "job-create" &&
    jobCreateMode.kind === "committed"
    ? jobCreateMode.jobRead
    : undefined;
  const selectedJobDetailsPanel = selectedJobDetailsPanelProps({
    snapshot,
    commands
  });
  const selectionEditCanBegin = !uploadDeletionIsActive(snapshot.uploadDeletion) && jobSelectionEditCanBegin(snapshot.jobScoped);
  const beginProviderEditAllowed = selectionEditCanBegin && analysisKindSelectionIsSettled(
    analysisKindState
  );
  const providerSelectionPanel = jobProviderSelectionPanelProps({
    snapshot,
    commands,
    beginEdit: (candidate) => {
      const started = commands.providerSelection.beginEditForJobAnalysis(
        candidate
      );
      if (started) revealRelevantColumn("provider-selection-edit-started");
      return started;
    },
    beginEditAllowed: beginProviderEditAllowed
  });
  const jobUploadCommands: WorkspaceCommands["jobUploadSet"] = {
    ...commands.jobUploadSet,
    beginEdit: (candidate, job) => {
      const started = commands.jobUploadSet.beginEdit(candidate, job);
      if (started) revealRelevantColumn("upload-selection-edit-started");
      return started;
    }
  };
  const providerSelection = columnJobProviderSelection(
    providerSelectionPanel.model,
    providerSelectionPanel.providerDirectory,
    { beginEditAllowed: beginProviderEditAllowed, showJobMembership: jobDetailsTarget === "selected-job" }
  );
  const selectionEditActive = jobSelectionEditIsActive(
    snapshot.jobScoped.providerSelection.workflow, snapshot.jobScoped.uploadSet
  );
  const providerEditKeepsJobAnalysis = jobProviderSelectionEditIsActive(
    snapshot.jobScoped.providerSelection.workflow
  );
  const derivationCandidate = snapshot.jobCreate.workflow.tag === "editing" ||
      snapshot.jobCreate.workflow.tag === "committed"
    ? snapshot.jobCreate.workflow
    : undefined;
  const discardCandidate = snapshot.jobCreate.workflow.tag === "editing" ||
      snapshot.jobCreate.workflow.tag === "rejected"
    ? snapshot.jobCreate.workflow
    : undefined;
  const selectedAnalysisIsAvailable = selectedJob !== undefined &&
    projectScope !== undefined &&
    scopedAnalysisKindSelectionTarget(
      analysisKindState,
      projectScope,
      selectedJob.snapshot.analysisKindRef
    ) !== undefined;
  const newFromSelectedDisabled =
    !selectedJobActionsAdmitted ||
    selectedJob?.specification === undefined ||
    selectedJobInputIsLoading ||
    jobCreateCardVisible ||
    jobCreateHasUserDraft(snapshot.jobCreate.workflow) ||
    derivationCandidate === undefined ||
    snapshot.jobList.selectionDisabled ||
    selectionEditActive ||
    !selectedAnalysisIsAvailable;

  const descriptionRecoveryInline = uploadDetailsTarget === "selected" &&
    snapshot.selectedUpload.status !== "idle" && snapshot.selectedUpload.upload !== undefined &&
    snapshot.uploadDescription.status !== "idle" && sameUploadResource(snapshot.selectedUpload.target, snapshot.uploadDescription.target);
  const uploadRecoveryVisible = (snapshot.uploadDescription.status !== "idle" && snapshot.uploadDescription.status !== "rejected") ||
    snapshot.uploadDeletion.status !== "idle" ||
    snapshot.uploadDownload.status === "preparing";
  const descriptionRecovery = <ColumnUploadDescriptionRecovery state={snapshot.uploadDescription}
    reading={snapshot.selectedUpload.status === "running" && snapshot.uploadDescription.status !== "idle" &&
      sameUploadResource(snapshot.selectedUpload.target, snapshot.uploadDescription.target)}
    inline={descriptionRecoveryInline} scope={projectScope} ready={snapshot.signingReadiness === "ready"}
    commands={commands.uploadDescription} reads={{ ...commands.selectedUpload, select: (target) => {
      commands.selectedUpload.select(target);
      setUploadDetailsTarget("selected");
      revealRelevantColumn("upload-selected");
    } }} />;
  return (
    <>
      <WorkspaceColumn
        id="projects"
        actions={(
          <ResourceRefreshButton
            label={PROJECT_DIRECTORY_LABELS.refresh}
            busy={projectsLoading && !projectsContinuing}
            disabled={projectReadLocked}
            resource={commands.resources.projects} />
        )}
      >
        <div className="column-workspace__content" data-horizontal-pan-background>
          {projects.map((project) => {
            const hasVisibleDescription = project.description.trim() !== "";
            return <InteractiveCard
              activation={{
                label: `Select Project ${project.projectRef}`,
                selected: snapshot.projectScope.selectedProjectRef ===
                  project.projectRef,
                disabled: snapshot.projectScope.projectSelectionLocked,
                onActivate: () => {
                  commands.projectScope.selectProject(project.projectRef);
                  revealRelevantColumn("project-selected");
                }
              }}
              identityColor={projectIdentityColor(
                project.projectRef,
                identityColorKey
              )}
              key={project.projectRef}
              heading={!hasVisibleDescription ? (
                <strong>
                  <ColumnOpaqueIdentifier
                    value={project.projectRef}
                    label={REFERENCE_LABELS.project}
                  />
                </strong>
              ) : (
                <ProgressiveText
                  presentation="card-heading"
                  text={project.description}
                  label={`Project description for ${project.projectRef}`}
                />
              )}
            >
              {!hasVisibleDescription ? null : (
                <DetailFacts>
                  <dt>{METADATA_LABELS.reference}</dt>
                  <dd>
                    <ColumnOpaqueIdentifier
                      value={project.projectRef}
                      label={REFERENCE_LABELS.project}
                    />
                  </dd>
                </DetailFacts>
              )}
              {snapshot.projectScope.selectedProjectRef === project.projectRef && projectScope !== undefined ?
                <ProjectUsage key={JSON.stringify(projectScope)} scope={projectScope} controller={commands.projectUsage.controller}
                  refresh={commands.projectUsage.refresh} /> : null}
            </InteractiveCard>;
          })}
          <ColumnCollectionState
            current={projectDiscovery.status !== "idle"}
            loading={projectsLoading}
            succeeded={projectDiscovery.status === "success"}
            shownCount={projects.length}
            labels={{
              unknown: "Projects unknown.",
              loading: PROJECT_DIRECTORY_LABELS.loading,
              empty: "No projects."
            }}
          />
          <FailureMessage
            subject="projects"
            state={projectDiscovery}
            visible
          />
          <ColumnContinuationButton
            label={PROJECT_DIRECTORY_LABELS.more}
            busy={projectsContinuing}
            available={projectContinuationAvailable}
            blocked={projectReadLocked}
            onClick={commands.projectScope.continueProjects}
          />
        </div>
      </WorkspaceColumn>
      <WorkspaceColumn
        id="analyses"
        actions={(
          <ResourceRefreshButton
            label="Refresh analyses"
            busy={analysesLoading && !analysesContinuing}
            disabled={
              projectScope === undefined ||
              snapshot.projectScope.analysisKindReadDisabled ||
              providerEditKeepsJobAnalysis ||
              analysesContinuing
            }
            resource={commands.resources.kinds} />
        )}
      >
        <div className="column-workspace__content" data-horizontal-pan-background>
          {analysisKinds.map((analysisKind) => (
            <InteractiveCard
              activation={{
                label: `Select ${analysisKind.name}`,
                selected: snapshot.projectScope.selectedAnalysisKindRef ===
                  analysisKind.analysisKindRef,
                disabled:
                  snapshot.projectScope.analysisKindSelectionDisabled ||
                  providerEditKeepsJobAnalysis,
                onActivate: () => {
                  commands.projectScope.selectAnalysisKindPreservingProviderEdit(
                    analysisKind.analysisKindRef
                  );
                  revealRelevantColumn("analysis-selected");
                }
              }}
              identityColor={analysisIdentityColor(
                analysisKind.analysisKindRef,
                identityColorKey
              )}
              key={analysisKind.analysisKindRef}
              heading={<strong>{analysisKind.name}</strong>}
            >
              <DetailFacts>
                <dt>{METADATA_LABELS.reference}</dt>
                <dd>
                  <ColumnOpaqueIdentifier
                    value={analysisKind.analysisKindRef}
                    label={REFERENCE_LABELS.analysisKind}
                  />
                </dd>
              </DetailFacts>
            </InteractiveCard>
          ))}
          <ColumnCollectionState
            current={analysisStateIsCurrent}
            loading={analysesLoading}
            succeeded={analysisKindState.status === "success"}
            shownCount={analysisKinds.length}
            labels={{
              unknown: "Analyses unknown.",
              loading: "Loading analyses.",
              empty: "No analyses."
            }}
          />
          <FailureMessage
            subject="analyses"
            state={analysisKindState}
            visible={analysisStateIsCurrent}
          />
          <ColumnContinuationButton
            label="Load more analyses"
            busy={analysesContinuing}
            available={analysisContinuationAvailable}
            blocked={snapshot.projectScope.analysisKindReadDisabled}
            onClick={commands.projectScope.continueAnalysisKinds}
          />
        </div>
      </WorkspaceColumn>
      <WorkspaceColumn
        id="providers"
        actions={(
          <ResourceRefreshButton
            label={PROVIDER_DIRECTORY_LABELS.refresh}
            busy={providersLoading && !providersContinuing}
            disabled={
              providerScope === undefined ||
              providersContinuing
            }
            resource={commands.resources.providers} />
        )}
      >
        <div className="column-workspace__content" data-horizontal-pan-background>
          {providerSelection.cards.map((card) => (
            <DetailCard
              id={workspaceMemberId("provider", card.providerRef)}
              tabIndex={-1}
              style={providerIdentityColor(card.providerRef, identityColorKey)}
              key={card.providerRef}
            >
              <DetailCardContent>
                <DetailCardHeader>
                  <span className="column-provider-card__heading">
                    <strong>{card.label}</strong>
                    {card.provider === undefined ? null : (
                      <ProviderInfo
                        description={card.provider.providerDescription}
                        label={card.label}
                        tooltipId={`provider-about-${card.providerRef}`}
                      />
                    )}
                  </span>
                </DetailCardHeader>
                {card.provider === undefined && !providerSelection.visible
                  ? null
                  : <DetailFacts>
                      <dt>{METADATA_LABELS.lastHello}</dt>
                      <dd>
                        {card.provider === undefined ? (
                          <StatusDisplay mark="unknown" label={LOCAL_STATE_LABELS.unknown}
                            title="Provider details are not in the loaded directory." />
                        ) : <StatusDisplay mark="success"
                          label={<RelativeTime timestamp={card.provider.lastHelloAt} />} />}
                      </dd>
                      {card.provider === undefined ? null : (
                        <>
                          <dt>{METADATA_LABELS.reference}</dt>
                          <dd>
                            <ColumnOpaqueIdentifier
                              value={card.providerRef}
                              label={REFERENCE_LABELS.provider}
                            />
                          </dd>
                        </>
                      )}
                      {providerSelection.visible ? (
                        <ProviderJobSelectionFact
                          disabledReason={providerSelection.mutationDisabledReason}
                          card={card}
                          state={providerSelection.state.kind}
                          onToggle={providerSelectionPanel.actions
                            .onToggleProvider}
                        />
                      ) : null}
                    </DetailFacts>}
                {card.provider === undefined ? null : (
                  <ProgressiveText
                    format="markdown"
                    text={card.provider.offeringDescription}
                    label={`${card.label} offering`}
                  />
                )}
              </DetailCardContent>
            </DetailCard>
          ))}
          <ColumnCollectionState
            current={providerStateIsCurrent}
            loading={providersLoading}
            succeeded={
              providerState.status === "success" && providerDirectoryComplete
            }
            shownCount={providerSelection.cards.length}
            labels={{
              unknown: "Providers unknown.",
              loading: "Loading providers.",
              empty: "No providers."
            }}
          />
          <FailureMessage
            subject="providers"
            state={providerState}
            visible={providerStateIsCurrent}
          />
          <ColumnContinuationButton
            label={PROVIDER_DIRECTORY_LABELS.more}
            busy={providersContinuing}
            available={providerContinuationAvailable}
            onClick={commands.analysisProvider.continue}
          />
        </div>
      </WorkspaceColumn>
      <WorkspaceColumn id="uploads" actions={<>
        <SymbolButton label="Add upload" symbol="+" busy={false}
          disabled={uploadFormOpen || uploadTransferActive || uploadDeletionIsActive(snapshot.uploadDeletion) || projectScope === undefined || snapshot.signingReadiness !== "ready"}
          onClick={() => { setUploadDraftScope(projectScope); setUploadFormOpen(true); setUploadDetailsTarget("creation"); revealRelevantColumn("upload-draft-opened"); }} />
        <ResourceRefreshButton label="Refresh uploads"
          busy={snapshot.uploads.status === "running" && snapshot.uploads.cursor === undefined}
          disabled={snapshot.projectScope.currentScope === undefined || snapshot.signingReadiness !== "ready" || snapshot.uploads.status === "running"}
          resource={commands.resources.uploads} />
      </>}>
        <div className="column-workspace__content" data-horizontal-pan-background>
          {!uploadFormOpen && !uploadTransferActive ? null : <ColumnUploadSubmissionCard state={snapshot.uploadTransfer}
            activation={{ label: "Select Upload submission", selected: uploadDetailsTarget === "creation", disabled: false,
              onActivate: () => { setUploadDetailsTarget("creation"); revealRelevantColumn("upload-draft-opened"); } }} />}
          <ColumnUploads selectedVisible={uploadDetailsTarget === "selected"} selected={snapshot.selectedUpload} onSelect={(target) => {
            if (snapshot.selectedUpload.status === "idle" || !sameUploadTarget(snapshot.selectedUpload.target, target)) {
              commands.selectedUpload.select(target);
            }
            setUploadDetailsTarget("selected"); revealRelevantColumn("upload-selected");
          }} identityColorKey={identityColorKey} state={snapshot.uploads} scope={snapshot.projectScope.currentScope} commands={commands.uploads}
            job={displayedJob} jobUploadSet={snapshot.jobScoped.uploadSet} jobUploadCommands={jobUploadCommands}
            ready={snapshot.signingReadiness === "ready"} />
        </div>
      </WorkspaceColumn>
      <WorkspaceColumn id="upload-details" actions={<ResourceRefreshButton label="Refresh Upload details"
        busy={snapshot.selectedUpload.status === "running"}
        disabled={uploadDetailsTarget !== "selected" || snapshot.signingReadiness !== "ready" ||
          snapshot.selectedUpload.status === "idle" || snapshot.selectedUpload.status === "running" ||
          uploadDescriptionBlocksRead(snapshot.uploadDescription, snapshot.selectedUpload.target)}
        resource={commands.resources.uploadDetails} />} >
        <div className="column-workspace__content" data-horizontal-pan-background>
          <div className="column-upload-stack" ref={uploadCreationElement} hidden={uploadDetailsTarget !== "creation"}>
          {!uploadFormOpen && !uploadTransferActive ? null : <ColumnUploadTransfer
            reportIssue={commands.notifications.reportIssue}
            state={snapshot.uploadTransfer} scope={uploadTransferActive || uploadDraftScopeIsCurrent ? projectScope : uploadDraftScope}
            {...(uploadDraftScope === undefined ? {} : { draftKey: JSON.stringify([uploadDraftScope.apiOrigin, uploadDraftScope.principalRef, uploadDraftScope.projectRef]) })}
            draftScopeMismatch={!uploadTransferActive && uploadDraftScope !== undefined && !uploadDraftScopeIsCurrent}
            draftOwnerMismatch={!uploadTransferActive && uploadDraftScope !== undefined && !uploadDraftOwnerIsCurrent}
            ready={snapshot.signingReadiness === "ready" && !uploadDeletionIsActive(snapshot.uploadDeletion) &&
              (uploadTransferActive || uploadDraftOwnerIsCurrent && uploadDraftScopeIsCurrent)} commands={commands.uploadTransfer}
            onCancel={() => { setUploadFormOpen(false); setUploadDraftScope(undefined); setUploadDetailsTarget("selected"); }} />}
          </div>
          <div className="column-upload-stack" hidden={uploadDetailsTarget !== "selected"}>
          {snapshot.selectedUpload.status === "idle" && uploadRecoveryVisible ? null : <ColumnUploadDetails state={snapshot.selectedUpload} identityColorKey={identityColorKey}
            description={snapshot.selectedUpload.status === "idle" || snapshot.selectedUpload.upload === undefined ? null :
              <ColumnUploadDescription
                key={JSON.stringify([snapshot.selectedUpload.target.scope.apiOrigin, snapshot.selectedUpload.target.scope.principalRef,
                  snapshot.selectedUpload.target.scope.projectRef, snapshot.selectedUpload.target.scope.credentialRevision,
                  snapshot.selectedUpload.target.uploadRef])}
                target={snapshot.selectedUpload.target} upload={snapshot.selectedUpload.upload}
                descriptionDrafts={descriptionDrafts}
                state={snapshot.uploadDescription} commands={commands.uploadDescription}
                recoveryControls={descriptionRecoveryInline ? descriptionRecovery : null}
                ready={snapshot.signingReadiness === "ready" && snapshot.selectedUpload.status === "success" &&
                  !uploadDeletionTargets(snapshot.uploadDeletion, snapshot.selectedUpload.target)} />}
            actions={<div className="column-workspace__actions"><ColumnUploadDeletionAction selected={snapshot.selectedUpload} state={snapshot.uploadDeletion}
              blocked={snapshot.signingReadiness !== "ready" || (snapshot.selectedUpload.status !== "idle" &&
                uploadDeletionIsBlocked(snapshot.selectedUpload.target, {
                  description: snapshot.uploadDescription, download: snapshot.uploadDownload,
                  transfer: snapshot.uploadTransfer, selectionEditing: selectionEditActive
                }))}
              commands={commands.uploadDeletion} />
              <ColumnUploadDownloadAction selected={snapshot.selectedUpload} state={snapshot.uploadDownload}
                deletion={snapshot.uploadDeletion} ready={snapshot.signingReadiness === "ready"} commands={commands.uploadDownload} />
            </div>} />}
          </div>
          {descriptionRecoveryInline ? null : descriptionRecovery}
          {snapshot.uploadDeletion.status === "idle" ? null : <ColumnUploadDeletion state={snapshot.uploadDeletion}
            scope={projectScope} ready={snapshot.signingReadiness === "ready" && !uploadDeletionIsBlocked({
              scope: snapshot.uploadDeletion.target.scope, uploadRef: snapshot.uploadDeletion.target.upload.uploadRef
            }, { description: snapshot.uploadDescription, download: snapshot.uploadDownload,
              transfer: snapshot.uploadTransfer, selectionEditing: selectionEditActive })}
            commands={commands.uploadDeletion} />}
          <ColumnUploadDownload state={snapshot.uploadDownload} commands={commands.uploadDownload} />

        </div>
      </WorkspaceColumn>
      <WorkspaceColumn
        id="jobs"
        actions={(
          <>
            <SymbolButton
              label="Add job"
              symbol="+"
              busy={false}
              disabled={
                jobCreateCardVisible || selectionEditActive
              }
              onClick={() => {
                jobCreatePanel.actions.onStartNewSubmission();
                setJobCreateCardVisible(true);
                setJobDetailsTarget("job-create");
                revealRelevantColumn("job-draft-opened");
              }}
            />
            <ResourceRefreshButton
              label={JOB_DIRECTORY_LABELS.refresh}
              busy={jobsLoading && !jobsContinuing}
              disabled={jobListRead.status !== "ready"}
              resource={commands.resources.jobs} />
          </>
        )}
      >
        <div className="column-workspace__content" data-horizontal-pan-background>
          {jobCreateCardVisible ? (
            <ColumnJobCard
              activation={{
                label: "Select Job submission",
                selected: jobDetailsTarget === "job-create",
                disabled: selectionEditActive,
                onActivate: () => {
                  setJobDetailsTarget("job-create");
                  revealRelevantColumn("job-draft-opened");
                }
              }}
              identityColorKey={identityColorKey}
              source={{ kind: "submission", model: jobCreatePanel.model }}
            />
          ) : null}
          {jobs.map((job) => (
            <ColumnJobCard
              activation={{
                label: `Select ${job.description}`,
                selected: jobDetailsTarget === "selected-job" &&
                  selectedJobRef === job.jobRef,
                disabled: snapshot.jobList.selectionDisabled,
                onActivate: () => {
                  setJobDetailsTarget("selected-job");
                  commands.jobList.select(job.jobRef);
                  revealRelevantColumn("job-selected");
                }
              }}
              identityColorKey={identityColorKey}
              key={job.jobRef}
              source={{ kind: "persisted", job }}
            />
          ))}
          <ColumnCollectionState
            current={jobStateIsCurrent}
            loading={jobsLoading}
            succeeded={jobListState.status === "success"}
            shownCount={directoryJobs.length}
            labels={{
              unknown: "Jobs unknown.",
              loading: JOB_DIRECTORY_LABELS.loading,
              empty: JOB_DIRECTORY_LABELS.empty
            }}
          />
          <FailureMessage
            subject="jobs"
            state={jobListState}
            visible={jobStateIsCurrent}
          />
          <ColumnContinuationButton
            label={JOB_DIRECTORY_LABELS.more}
            busy={jobsContinuing}
            available={jobContinuationAvailable}
            blocked={jobListRead.status !== "ready"}
            onClick={commands.jobList.continue}
          />
        </div>
      </WorkspaceColumn>
      <WorkspaceColumn
        id="job-details"
        actions={(
          createdJobRead === undefined ? (
            <ResourceRefreshButton
              label="Refresh job details"
              busy={selectedJobDetailsReadAction.busy}
              disabled={selectedJobDetailsReadAction.blocked}
              resource={commands.resources.jobDetails}
            />
          ) : (
            <ColumnRefreshButton
              label="Refresh job details"
              busy={createdJobRead.status === "pending" || createdJobRead.status === "running"}
              disabled={jobCreateMode.kind !== "committed" || !jobCreateMode.committedReadAllowed}
              onClick={() => {
                if (createdJobRead.status === "failed") {
                  jobCreatePanel.actions.onReadCommittedJob();
                  return;
                }
                if (selectedJob !== undefined && selectedJobActionsAdmitted) {
                  commands.selectedJob.refresh(selectedJob);
                }
              }}
            />
          )
        )}
      >
        <ColumnJobDetails
          target={jobDetailsTarget}
          identityColorKey={identityColorKey}
          jobCreate={jobCreatePanel}
          attachments={<ColumnJobUploadSet selectedUpload={snapshot.selectedUpload} uploads={snapshot.uploads} manualReadStatus={manualReadStatus} identityColorKey={identityColorKey} job={displayedJob} state={snapshot.jobScoped.uploadSet}
            ready={snapshot.signingReadiness === "ready"} beginEditAllowed={selectionEditCanBegin} commands={jobUploadCommands} />}
          selectedJob={selectedJobDetailsPanel}
          selectedJobIsCurrent={selectedJobIsCurrent}
          selectedJobInputIsLoading={selectedJobInputIsLoading}
          manualReadStatus={manualReadStatus}
          providerSelection={providerSelection}
          providerSelectionActions={providerSelectionPanel.actions}
          providerSelectionEditActions={providerSelectionPanel.editActions}
          stateUpdate={stateUpdate}
          {...(retainedDesiredState === undefined
            ? {}
            : { retainedDesiredState })}
          {...(blockedDeletionCandidate === undefined
            ? {}
            : { blockedDeletionCandidate })}
          cancellation={jobCancellationPanel}
          deletion={jobDeletion}
          newFromSelected={{
            disabled: newFromSelectedDisabled,
            onStart: () => {
              if (
                derivationCandidate === undefined ||
                selectedJob === undefined
              ) return;
              if (!commands.jobCreate.startFromSelected(
                derivationCandidate,
                selectedJob
              )) return;
              setJobCreateCardVisible(true);
              setJobDetailsTarget("job-create");
            }
          }}
          {...(jobDescriptionRetention === undefined ? {} : { descriptionRetention: jobDescriptionRetention })}
          {...(discardCandidate === undefined || !jobCreateCardVisible
            ? {}
            : {
                onDiscardDraft: () => {
                  if (!commands.jobCreate.discardDraft(discardCandidate)) return;
                  setJobCreateCardVisible(false);
                  setJobDetailsTarget("selected-job");
                }
              })}
        />
      </WorkspaceColumn>
      <WorkspaceColumn
        id="attempts"
        actions={(
          <ResourceRefreshButton
            label="Refresh attempts"
            busy={attemptsRefreshAction.busy}
            disabled={attemptsRefreshAction.blocked}
            resource={commands.resources.attempts} />
        )}
      >
        <div className="column-workspace__content" data-horizontal-pan-background>
          {attempts.map((attempt) => (
            <ColumnExecutionAttempt
              key={attempt.executionAttemptRef}
              attempt={attempt}
              identityColorKey={identityColorKey}
            />
          ))}
          <ColumnCollectionState
            current={attemptStateIsCurrent}
            loading={attemptsLoading}
            succeeded={attemptState.status === "success"}
            shownCount={attempts.length}
            labels={{
              unknown: "Attempts unknown.",
              loading: "Loading attempts.",
              empty: "No attempts."
            }}
          />
          <FailureMessage
            subject="attempts"
            state={attemptState}
            visible={attemptStateIsCurrent}
          />
          <ColumnContinuationButton
            label="Load more attempts"
            busy={attemptsContinuationAction.busy}
            available={attemptContinuationAvailable}
            blocked={attemptsContinuationAction.blocked}
            onClick={commands.executionAttempts.continue}
          />
        </div>
      </WorkspaceColumn>
      <WorkspaceColumn
        id="results"
        actions={(
          <ResourceRefreshButton
            label={RESULT_DIRECTORY_LABELS.refresh}
            busy={resultsRefreshAction.busy}
            disabled={resultsRefreshAction.blocked}
            resource={commands.resources.results} />
        )}
      >
        <div className="column-workspace__content" data-horizontal-pan-background>
          {results.map((result) => {
            const credentialRef = snapshot.identity.credential?.credentialId;
            return (
              <ColumnAnalysisResultCard
                key={result.analysisResultRef}
                result={result}
                identityColorKey={identityColorKey}
                href={jobScope === undefined || credentialRef === undefined
                  ? undefined
                  : buildResultViewerHref({
                      jobRef: jobScope.jobRef,
                      analysisResultRef: result.analysisResultRef,
                      credentialRef
                    })}
              />
            );
          })}
          <ColumnCollectionState
            current={resultListIsCurrent}
            loading={resultsLoading}
            succeeded={resultList.status === "success"}
            shownCount={results.length}
            labels={{
              unknown: "Results unknown.",
              loading: "Loading results.",
              empty: "No results."
            }}
          />
          <FailureMessage
            subject="results"
            state={resultList}
            visible={resultListIsCurrent}
          />
          <ColumnContinuationButton
            label={RESULT_DIRECTORY_LABELS.more}
            busy={resultsContinuationAction.busy}
            available={resultContinuationAvailable}
            blocked={resultsContinuationAction.blocked}
            onClick={commands.analysisResults.continue}
          />
        </div>
      </WorkspaceColumn>
    </>
  );
}

function ProviderJobSelectionFact({
  card,
  state,
  disabledReason,
  onToggle
}: Readonly<{
  card: ColumnProviderCard;
  disabledReason: string | undefined;
  state: ColumnJobProviderSelection["state"]["kind"];
  onToggle: (
    providerRef: ColumnProviderCard["providerRef"],
    selected: boolean
  ) => void;
}>) {
  return <ColumnJobMembershipFact selected={state === "unknown" ? null : card.selected}
    editing={card.editable} disabled={card.editDisabled} disabledReason={disabledReason}
    saving={state === "saving"} unconfirmed={state === "unconfirmed"}
    label={jobSelectionChoiceLabel(card.label)}
    noun="provider" onChange={(selected) => onToggle(card.providerRef, selected)} />;
}

function ColumnAnalysisResultCard({
  result,
  identityColorKey,
  href
}: Readonly<{
  result: AnalysisResultListItem;
  identityColorKey: number;
  href: string | undefined;
}>) {
  return <ResultDetails
    reference={result.analysisResultRef}
    facts={result}
    mode="summary"
    style={providerIdentityColor(result.providerRef, identityColorKey)}
    {...(href === undefined ? {} : { href })}
  />;
}

function projectReadIsLocked(snapshot: WorkspaceViewProps["snapshot"]): boolean {
  return snapshot.signingReadiness !== "ready" ||
    snapshot.projectScope.projectDiscovery.status === "running";
}

function WorkspaceColumn({
  actions,
  children,
  id
}: Readonly<{
  actions?: ReactNode;
  children: ReactNode;
  id: WorkspaceColumnId;
}>) {
  const { description, title } = WORKSPACE_COLUMN_DEFINITIONS[id];
  const headingId = `column-${id}`;
  const tooltipId = `${headingId}-about`;
  return (
    <section
      className="column-workspace__column"
      aria-labelledby={headingId}
      data-workspace-column={id}
      data-horizontal-pan-background
    >
      <header
        className="column-workspace__header"
        data-horizontal-pan-background
      >
        <div className="column-workspace__heading">
          <h2 id={headingId}>{title}</h2>
          <InformationTooltip
            description={description}
            label={title}
            tooltipId={tooltipId}
          />
        </div>
        {actions === undefined ? null : (
          <div className="column-workspace__actions">{actions}</div>
        )}
      </header>
      <div className="column-workspace__body">
        {children}
      </div>
    </section>
  );
}

type FailureState =
  | WorkspaceViewProps["snapshot"]["projectScope"]["projectDiscovery"]
  | WorkspaceViewProps["snapshot"]["projectScope"]["analysisKindDiscovery"]
  | WorkspaceViewProps["snapshot"]["analysisProvider"]["state"]
  | WorkspaceViewProps["snapshot"]["jobList"]["state"]
  | WorkspaceViewProps["snapshot"]["jobScoped"]["executionAttempts"]
  | WorkspaceViewProps["snapshot"]["jobScoped"]["analysisResults"]["list"];

type ColumnFailureSubject =
  | "projects"
  | "analyses"
  | "providers"
  | "jobs"
  | "attempts"
  | "results";

function FailureMessage({
  subject,
  state,
  visible
}: Readonly<{
  subject: ColumnFailureSubject;
  state: FailureState;
  visible: boolean;
}>) {
  if (
    !visible ||
    state.status === "idle" ||
    state.status === "running" ||
    state.status === "success"
  ) return null;
  return <p role="alert">{columnFailureMessage(subject, state)}</p>;
}

export function columnFailureMessage(
  subject: ColumnFailureSubject,
  state: Exclude<FailureState, { status: "idle" | "running" | "success" }>
): string {
  const prefix = `Could not load ${subject}.`;
  if (state.status === "authentication-failure") {
    return `${prefix} ${state.title}`;
  }
  if (state.status === "problem") {
    const message = `${prefix} ${state.title}`;
    return `${message}${/[.!?]$/.test(message) ? "" : "."} Select “Refresh ${subject}” to read again.`;
  }
  if (state.status === "timeout" || state.status === "network-error") {
    return `${prefix} ${state.message}`;
  }
  if (state.status === "response-too-large") {
    return `${prefix} ${state.message}`;
  }
  if (state.status === "error" && state.cause === "request-failure") {
    return `${prefix} ${state.message}`;
  }
  if (state.status === "invalid") return `${prefix} ${state.message}`;
  if (
    state.status === "aggregation-conflict" ||
    (state.status === "error" && state.cause === "aggregation-conflict")
  ) {
    return `${prefix} The service returned inconsistent records. Select “Refresh ${subject}” to try again.`;
  }
  return `${prefix} The response could not be displayed. Select “Refresh ${subject}” to try again.`;
}
