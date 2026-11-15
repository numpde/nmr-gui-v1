import { uploadTransferReference } from "./upload-presentation";
import { CompactCardHeading } from "../../ui/CompactCardHeading";
import { StatusIcon } from "../../ui/StatusDisplay";
import { DetailCardMetadata } from "../../ui/DetailCardMetadata";
import { formatByteCount } from "../../ui/format-byte-count";
import { InteractiveCard, type InteractiveCardActivation } from "./InteractiveCard";
import type { UploadTransferState } from "./upload-transfer-state";
import { UPLOAD_LABELS } from "./upload-presentation";
import { LOCAL_STATE_LABELS } from "../../ui/state-display";

/** Navigates to the local form without copying its unsent File or description. */
export function ColumnUploadSubmissionCard({ state, activation }: Readonly<{
  state: UploadTransferState; activation: InteractiveCardActivation;
}>) {
  const transfer = state.status === "running" || state.status === "recovery" ? state.transfer : null;
  const title = transfer?.file.name ?? "New Upload";
  return <InteractiveCard reference={uploadTransferReference(state)} activation={activation} className="column-submission-card"
    heading={<CompactCardHeading title={title}>{title}</CompactCardHeading>}
    headingAccessory={<StatusIcon mark={state.status === "running" ? "progress" : state.status === "recovery" ? "unknown" : "edit"}
      label={state.status === "running" ? "Uploading" : state.status === "recovery" ? UPLOAD_LABELS.recovery : LOCAL_STATE_LABELS.draft} />}>
    {transfer === null ? null : <DetailCardMetadata>{formatByteCount(transfer.reservation.byteLength)}</DetailCardMetadata>}
  </InteractiveCard>;
}
