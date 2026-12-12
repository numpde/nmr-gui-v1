import { createContext, useContext, type ComponentPropsWithoutRef } from "react";
import type { CardReference } from "./card-reference";
import { ReferenceNotificationContext } from "./use-notification-queue";
import "./icon-button.css";
import "./detail-card.css";

const ReferenceContext = createContext<CardReference | null>(null);

export function DetailCard({
  as: Component = "article",
  className,
  reference,
  children,
  ...props
}: Readonly<ComponentPropsWithoutRef<"article"> & {
  as?: "article" | "div" | "section";
  reference: CardReference | null;
}>) {
  return <ReferenceContext.Provider value={reference}>
    <Component {...props} data-card-reference={reference?.value}
      className={className === undefined ? "detail-card" : `detail-card ${className}`}>
      {children}
    </Component>
  </ReferenceContext.Provider>;
}

/** The card owns its identity; every header uses the same inspection control. */
export function DetailCardReference() {
  const reference = useContext(ReferenceContext);
  const showReference = useContext(ReferenceNotificationContext);
  return reference === null ? null : <button
    type="button"
    className="icon-button reference-button"
    aria-label={`Show ${reference.label}`}
    title={`Show ${reference.label}`}
    onClick={() => showReference(reference)}
  >
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M9 3 6 21M18 3l-3 18M4 9h17M3 15h17" />
    </svg>
  </button>;
}
