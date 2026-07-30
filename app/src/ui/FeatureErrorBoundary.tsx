import { Component, type ReactNode } from "react";

type FeatureErrorBoundaryProps = Readonly<{
  children: ReactNode;
  failureMessage?: string;
  label: string;
  retryLabel?: string;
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

    return (
      <section role="alert">
        <p className="message-error">{this.props.label} stopped rendering.</p>
        <p>
          {this.props.failureMessage ??
            "This part of the page was replaced after an unexpected rendering failure."}
        </p>
        <button
          type="button"
          className="secondary-button"
          onClick={() => this.setState({ status: "healthy" })}
        >
          {this.props.retryLabel ?? "Retry rendering"}
        </button>
      </section>
    );
  }
}
