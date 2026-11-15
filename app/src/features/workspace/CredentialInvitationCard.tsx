import { DetailCard } from "../../ui/DetailCard";
import { DetailCardContent } from "../../ui/DetailCardContent";
import { DetailCardHeader } from "../../ui/DetailCardHeader";
import { SymbolButton } from "../../ui/SymbolButton";
import type { WorkspaceIdentityCommands, WorkspaceIdentitySnapshot } from "./workspace-view";

export function CredentialInvitationCard({ identity, commands }: Readonly<{
  identity: WorkspaceIdentitySnapshot;
  commands: WorkspaceIdentityCommands;
}>) {
  const invitation = identity.invitation;
  if (invitation === undefined || invitation.status === "closed") return null;
  const activating = invitation.status === "activating";
  return (
    <DetailCard reference={null} aria-label="Pending invitation">
      <DetailCardContent>
        <DetailCardHeader><strong>Invitation</strong></DetailCardHeader>
        <p>To request a credential, choose “Activate”. The invitation is held here only until you reload or close the page.</p>
        <div className="column-workspace__actions">
          <SymbolButton label="Activate" symbol="✓" busy={activating}
            disabled={activating || identity.credentialChangeLocked || identity.importWorkflow.status === "importing"}
            onClick={() => commands.activateInvitation?.()} />
          <SymbolButton label="Dismiss invitation" symbol="×" busy={false} disabled={activating}
            onClick={() => commands.dismissInvitation?.()} />
        </div>
        {activating ? <p role="status">Activating invitation…</p> : null}
        {invitation.status === "pending" && invitation.error ? <p role="alert">{invitation.error}</p> : null}
      </DetailCardContent>
    </DetailCard>
  );
}
