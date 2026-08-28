import type { ComponentPropsWithoutRef } from "react";

import "./detail-card.css";

export function DetailCard({
  as: Component = "article",
  className,
  ...props
}: Readonly<ComponentPropsWithoutRef<"article"> & {
  as?: "article" | "div" | "section";
}>) {
  return <Component
    {...props}
    className={className === undefined
      ? "detail-card"
      : `detail-card ${className}`}
  />;
}
