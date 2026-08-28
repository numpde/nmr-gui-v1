import type { ComponentPropsWithoutRef } from "react";
import "./detail-card.css";

export function DetailCardContent({
  className,
  ...props
}: Readonly<ComponentPropsWithoutRef<"div">>) {
  return <div
    {...props}
    className={className === undefined
      ? "detail-card-content"
      : `detail-card-content ${className}`}
  />;
}
