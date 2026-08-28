import type { ComponentPropsWithoutRef } from "react";
import "./detail-card.css";

export function DetailCardMetadata({
  className,
  ...props
}: Readonly<ComponentPropsWithoutRef<"small">>) {
  return <small
    {...props}
    className={className === undefined
      ? "detail-card-metadata"
      : `detail-card-metadata ${className}`}
  />;
}
