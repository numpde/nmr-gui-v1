import { SymbolButton } from "./SymbolButton";
import { Component, type ReactNode } from "react";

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
          label={retryLabel}
          symbol="↻"
          className="secondary-button"
          disabled={false}
          busy={false}
          onClick={() => this.setState({ status: "healthy" })}
        />}
      </section>
    );
  }
}
