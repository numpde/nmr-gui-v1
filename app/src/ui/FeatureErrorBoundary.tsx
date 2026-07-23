import { Component, type ReactNode } from "react";

type FeatureErrorBoundaryProps = Readonly<{
  children: ReactNode;
  label: string;
}>;

type FeatureErrorBoundaryState =
  | Readonly<{ status: "healthy" }>
  | Readonly<{ status: "failed"; error: Error }>;

/** Contains descendant render and lifecycle failures within one UI subtree. */
export class FeatureErrorBoundary extends Component<
  FeatureErrorBoundaryProps,
  FeatureErrorBoundaryState
> {
  override state: FeatureErrorBoundaryState = { status: "healthy" };

  static getDerivedStateFromError(thrown: unknown): FeatureErrorBoundaryState {
    return {
      status: "failed",
      error: normalizeThrownValue(thrown)
    };
  }

  override render(): ReactNode {
    if (this.state.status === "healthy") return this.props.children;

    const { error } = this.state;
    return (
      <section role="alert">
        <p className="message-error">{this.props.label} failed.</p>
        <p>{error.message}</p>
      </section>
    );
  }
}

function normalizeThrownValue(thrown: unknown): Error {
  return thrown instanceof Error
    ? thrown
    : new Error("A component threw a non-Error value.");
}
