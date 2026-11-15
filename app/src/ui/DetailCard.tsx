import { createContext, useContext, type ComponentPropsWithoutRef } from "react";
import { ReferencePopover, type CardReference } from "./ReferencePopover";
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
  return reference === null ? null : <ReferencePopover {...reference} />;
}
