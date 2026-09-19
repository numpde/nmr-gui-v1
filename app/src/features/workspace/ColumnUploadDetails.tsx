import type { ReactNode } from "react";
import type { SelectedUploadState } from "./selected-upload-state";
import { DetailCard } from "../../ui/DetailCard";
import { DetailCardContent } from "../../ui/DetailCardContent";
import { DetailCardHeader } from "../../ui/DetailCardHeader";
import { DetailFacts } from "../../ui/DetailFacts";
import { uploadIdentityColor } from "../../ui/identity-color";
import { formatByteCount } from "../../ui/format-byte-count";
import { ColumnOpaqueIdentifier } from "./ColumnOpaqueIdentifier";
import { ProgressiveText } from "./ProgressiveText";
import { RelativeTime } from "../RelativeTime";

export function ColumnUploadDetails({ state, identityColorKey, actions, description }: Readonly<{
  state: SelectedUploadState; identityColorKey: number; actions?: ReactNode; description?: ReactNode;
}>) {
  if (state.status === "idle") return <p>Select an Upload to view its details.</p>;
  return <>
    <DetailCard style={uploadIdentityColor(state.target.uploadRef, identityColorKey)}>
      <DetailCardContent>
        <DetailCardHeader actions={actions}><ColumnOpaqueIdentifier value={state.target.uploadRef} label="Upload reference" /></DetailCardHeader>
        {state.upload === undefined ? null : <>
          {description ?? <ProgressiveText text={state.upload.description} label="Upload description" />}
          <DetailFacts>
            <dt>Size</dt><dd>{formatByteCount(state.upload.byteLength)}</dd>
            <dt>Created</dt><dd><RelativeTime timestamp={state.upload.createdAt} /></dd>
            <dt>Finalized</dt><dd>{state.upload.finalizedAt === null ? "Not finalized" : <RelativeTime timestamp={state.upload.finalizedAt} />}</dd>
            <dt>Created by</dt><dd><ColumnOpaqueIdentifier value={state.upload.creatorRef} label="Upload creator" /></dd>
          </DetailFacts>
        </>}
        {state.status === "running" ? <p role="status">Loading Upload details.</p> : null}
        {state.status === "error" ? <p role="alert">{state.message}</p> : null}
      </DetailCardContent>
    </DetailCard>
  </>;
}
