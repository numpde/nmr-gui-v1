import { ReferenceLabel } from "../../ui/ReferenceLabel";
import type { ReactNode } from "react";
import type { SelectedUploadState } from "./selected-upload-state";
import { DetailSummary } from "../../ui/DetailSummary";
import { DetailFacts } from "../../ui/DetailFacts";
import { InlineDisclosure } from "../../ui/InlineDisclosure";
import { uploadIdentityColor } from "../../ui/identity-color";
import { formatByteCount } from "../../ui/format-byte-count";
import { ColumnOpaqueIdentifier } from "./ColumnOpaqueIdentifier";
import { ColumnStateIndicator } from "./ColumnStateIndicator";
import { RelativeTime } from "../RelativeTime";
import { UPLOAD_LABELS } from "./upload-presentation";
import { METADATA_LABELS, REFERENCE_LABELS, RESOURCE_LABELS } from "../../ui/resource-presentation";

export function ColumnUploadDetails({ state, identityColorKey, actions, description }: Readonly<{
  state: SelectedUploadState; identityColorKey: number; actions: ReactNode; description: ReactNode;
}>) {
  if (state.status === "idle") return <ColumnStateIndicator kind="unknown" label="Upload details unknown." />;
  return <>
    {state.upload === undefined ? null : <DetailSummary
      style={uploadIdentityColor(state.target.uploadRef, identityColorKey)}
      description={description}
      facts={<>
        <DetailFacts>
          <dt><ReferenceLabel /></dt><dd><ColumnOpaqueIdentifier value={state.target.uploadRef} label={REFERENCE_LABELS.upload} /></dd>
          <dt>{METADATA_LABELS.size}</dt><dd>{formatByteCount(state.upload.byteLength)}</dd>
          <dt>{METADATA_LABELS.created}</dt><dd><RelativeTime timestamp={state.upload.createdAt} /></dd>
          <dt>{UPLOAD_LABELS.finalized}</dt><dd>{state.upload.finalizedAt === null ? UPLOAD_LABELS.notFinalized : <RelativeTime timestamp={state.upload.finalizedAt} />}</dd>
        </DetailFacts>
        <InlineDisclosure label="Additional Upload details">
          <DetailFacts>
            <dt>{RESOURCE_LABELS.project}</dt><dd><ColumnOpaqueIdentifier value={state.target.scope.projectRef} label={REFERENCE_LABELS.project} /></dd>
            <dt>Created by</dt><dd><ColumnOpaqueIdentifier value={state.upload.creatorRef} label="Upload creator" /></dd>
          </DetailFacts>
        </InlineDisclosure>
      </>}
    />}
    {state.status === "running" && state.upload === undefined ? <ColumnStateIndicator kind="loading" label="Loading Upload details." /> : null}
    {state.status === "error" ? <ColumnStateIndicator kind="unknown" label="Upload details unavailable. Refresh details to try again." /> : null}
    {actions}
  </>;
}
