import { ReferenceLabel } from "../../ui/ReferenceLabel";
import type { JobListItem } from "../../api/job-list";
import {
  StatusIcon,
  type StatusMarkKind
} from "../../ui/StatusDisplay";
import { DetailFacts } from "../../ui/DetailFacts";
import { CompactCardHeading } from "../../ui/CompactCardHeading";
import { jobStateDisplay } from "../job-details/job-state-display";
import { ColumnOpaqueIdentifier } from "./ColumnOpaqueIdentifier";
import {
  InteractiveCard,
  type InteractiveCardActivation
} from "./InteractiveCard";
import { analysisIdentityColor } from "../../ui/identity-color";
import type {
  JobCreatePanelMode,
  JobCreatePanelModel
} from "./job-create-panel-model";
import { REFERENCE_LABELS, RESOURCE_LABELS } from "../../ui/resource-presentation";
import { LOCAL_STATE_LABELS } from "../../ui/state-display";

type JobCardSource =
  | Readonly<{
      kind: "submission";
      model: JobCreatePanelModel;
    }>
  | Readonly<{
      kind: "persisted";
      job: JobListItem;
    }>;

type JobCardStatus = Readonly<{
  mark: StatusMarkKind;
  label: string;
}>;

const JOB_SUBMISSION_STATUS = {
  editing: { mark: "edit", label: LOCAL_STATE_LABELS.draft },
  /** @messageContext A Job submission is being cryptographically signed. */
  signing: { mark: "progress", label: "Signing" },
  "awaiting-confirmation": {
    mark: "progress",
    label: "Awaiting confirmation"
  },
  unconfirmed: { mark: "unknown", label: "Submission unconfirmed" },
  rejected: { mark: "failure", label: "Submission rejected" },
  /** @messageContext A Job submission has been committed, rather than a creation timestamp caption. */
  committed: { mark: "success", label: "Created" }
} as const satisfies Readonly<Record<JobCreatePanelMode["kind"], JobCardStatus>>;

export function ColumnJobCard({
  activation,
  identityColorKey,
  source
}: Readonly<{
  activation: InteractiveCardActivation;
  identityColorKey: number;
  source: JobCardSource;
}>) {
  const content = source.kind === "submission"
    ? submissionCardContent(source.model)
    : persistedCardContent(source.job);
  const identityColor = content.analysisKindRef === null
    ? undefined
    : analysisIdentityColor(content.analysisKindRef, identityColorKey);

  return <InteractiveCard
    activation={activation}
    {...(identityColor === undefined ? {} : { identityColor })}
    {...(source.kind === "submission"
      ? { className: "column-submission-card" }
      : {})}
    heading={(
      <CompactCardHeading
        title={content.title}
      >
        {content.title}
      </CompactCardHeading>
    )}
    headingAccessory={(
      <StatusIcon {...content.status} className="column-job-card__status" />
    )}
  >
    <DetailFacts>
      <dt><ReferenceLabel /></dt>
      <dd>{content.reference.kind === "missing"
        ? <MissingJobCardFact label={content.reference.label} />
        : <ColumnOpaqueIdentifier
            value={content.reference.value}
            label={content.reference.label}
          />}</dd>
      <dt>{RESOURCE_LABELS.analysis}</dt>
      <dd>{content.analysisKindRef === null
        ? <MissingJobCardFact label="Analysis kind not selected" />
        : <ColumnOpaqueIdentifier
            value={content.analysisKindRef}
            label={REFERENCE_LABELS.analysisKind}
          />}</dd>
    </DetailFacts>
  </InteractiveCard>;
}

function submissionCardContent(model: JobCreatePanelModel) {
  const committed = model.mode.kind === "committed"
    ? model.mode.result
    : undefined;
  return {
    title: model.draft.description.trim() || "New job",
    status: committed?.replayed === true
      ? { mark: "success", label: "Replayed" } as const
      : JOB_SUBMISSION_STATUS[model.mode.kind],
    reference: committed === undefined
      ? model.draft.operationRef === null
        ? {
            kind: "missing",
            label: "Operation reference not assigned"
          } as const
        : {
            kind: "present",
            value: model.draft.operationRef,
            label: REFERENCE_LABELS.operation
          } as const
      : {
          kind: "present",
          value: committed.jobRef,
          label: REFERENCE_LABELS.job
        } as const,
    analysisKindRef: committed?.analysisKindRef ?? model.draft.analysisKindRef
  };
}

function persistedCardContent(job: JobListItem) {
  return {
    title: job.description,
    status: jobStateDisplay(job.state),
    reference: {
      kind: "present",
      value: job.jobRef,
      label: REFERENCE_LABELS.job
    } as const,
    analysisKindRef: job.analysisKindRef
  };
}

function MissingJobCardFact({ label }: Readonly<{ label: string }>) {
  return <>
    <span aria-hidden="true">—</span>
    <span className="column-workspace__state-label">{label}</span>
  </>;
}
