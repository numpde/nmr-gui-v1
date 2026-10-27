import { authenticationVerificationMessage } from "./authentication-verification-presentation";
import { SymbolButton } from "../../ui/SymbolButton";
import type { AuthenticationVerificationState } from "./authentication-verification-state";

export type AuthenticationVerificationPanelProps = Readonly<{
  state: AuthenticationVerificationState;
  onVerify: () => void;
}>;

export function AuthenticationVerificationPanel({
  state,
  onVerify
}: AuthenticationVerificationPanelProps) {
  const message = authenticationVerificationMessage(state);
  const running = state.status === "running";

  return (
    <section className="workspace-panel" aria-label="API authentication">
      <h3>API authentication</h3>
      <div className="workflow-actions">
        <SymbolButton
          label="Verify API authentication"
          symbol="✓"
          className="secondary-button"
          disabled={running}
          aria-busy={running}
          busy={false}
          onClick={onVerify}
        />
        {message === undefined ? null : <span role="status">{message}</span>}
      </div>
    </section>
  );
}
