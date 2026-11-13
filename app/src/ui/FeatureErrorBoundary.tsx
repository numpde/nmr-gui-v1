import { SymbolButton } from "./SymbolButton";
import { Component, createRef, type ReactNode } from "react";

type FeatureErrorBoundaryProps = Readonly<{
  children: ReactNode;
  failureMessage?: string;
  label: string;
  retryLabel?: string;
  retry?: boolean;
}>;

type FeatureErrorBoundaryState =
  | Readonly<{ status: "healthy" }>
  | Readonly<{ status: "failed" }>;

/**
 * Replaces failed descendant render or lifecycle output without exposing the
 * thrown value. Retry explicitly remounts the subtree; callers still own any
 * business effects or request semantics triggered by that remount.
 */
export class FeatureErrorBoundary extends Component<
  FeatureErrorBoundaryProps,
  FeatureErrorBoundaryState
> {
  override state: FeatureErrorBoundaryState = { status: "healthy" };
  private readonly retryButton = createRef<HTMLButtonElement>();

  static getDerivedStateFromError(_thrown: unknown): FeatureErrorBoundaryState {
    return { status: "failed" };
  }

  override render(): ReactNode {
    if (this.state.status === "healthy") return this.props.children;

    const retryLabel = this.props.retryLabel ?? "Try again";
    return (
      <section role="alert">
        <p className="message-error">{this.props.label} could not be displayed.</p>
        <p>
          {this.props.failureMessage ??
            `Try reopening this part of the page with “${retryLabel}”.`}
        </p>
        {this.props.retry === false ? null : <SymbolButton
          ref={this.retryButton}
          label={retryLabel}
          symbol="↻"
          className="secondary-button"
          disabled={false}
          busy={false}
          onClick={(event) => {
            const button = event.currentTarget;
            const restoreFocus = document.activeElement === button;
            const parent = button.parentElement?.parentElement;
            this.setState({ status: "healthy" }, () => {
              if (!restoreFocus || (document.activeElement !== document.body && document.activeElement !== button)) return;
              if (this.state.status === "failed") {
                this.retryButton.current?.focus({ preventScroll: true });
                return;
              }
              const region = parent?.closest<HTMLElement>("section[aria-labelledby], section[aria-label], [role=region][aria-label], main") ??
                parent?.querySelector<HTMLElement>("main") ?? parent;
              if (region === null || region === undefined || !region.isConnected) return;
              const hadTabIndex = region.hasAttribute("tabindex");
              if (!hadTabIndex) region.setAttribute("tabindex", "-1");
              region.focus({ preventScroll: true });
              if (!hadTabIndex) region.removeAttribute("tabindex");
            });
          }}
        />}
      </section>
    );
  }
}
