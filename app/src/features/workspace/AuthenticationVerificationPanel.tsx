import {
  authenticationVerificationMessage,
  type AuthenticationVerificationState
} from "./authentication-verification-state";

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
        <button
          type="button"
          className="secondary-button"
          onClick={onVerify}
          disabled={running}
          aria-busy={running}
        >
          Verify API authentication
        </button>
        {message === undefined ? null : <span role="status">{message}</span>}
      </div>
    </section>
  );
}
