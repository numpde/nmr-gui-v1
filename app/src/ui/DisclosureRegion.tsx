import { useId, type ReactNode } from "react";
import { DisclosureButton } from "./DisclosureButton";
import "./disclosure-region.css";

export function DisclosureRegion({
  label,
  buttonLabel = label,
  children,
  expanded,
  action,
  onToggle
}: Readonly<{
  label: string;
  buttonLabel?: string;
  children: ReactNode;
  expanded: boolean;
  action: "expand" | "collapse";
  onToggle: () => void;
}>) {
  const contentId = useId();
  return <div className="disclosure-region">
    <section
      id={contentId}
      className="disclosure-region__content"
      aria-label={label}
      hidden={!expanded}
    >{children}</section>
    <DisclosureButton
      label={buttonLabel}
      action={action}
      contentId={contentId}
      expanded={expanded}
      onClick={onToggle}
    />
  </div>;
}
