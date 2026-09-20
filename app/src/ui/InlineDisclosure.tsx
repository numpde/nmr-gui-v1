import { DisclosureButton } from "./DisclosureButton";
import { useId, useState, type ReactNode } from "react";
import "./inline-disclosure.css";

export function InlineDisclosure({
  label,
  children,
  initiallyExpanded = false
}: Readonly<{
  label: string;
  children: ReactNode;
  initiallyExpanded?: boolean;
}>) {
  const [expanded, setExpanded] = useState(initiallyExpanded);
  const contentId = useId();
  return <div className="inline-disclosure">
    <DisclosureButton
      label={label}
      action={expanded ? "collapse" : "expand"}
      contentId={contentId}
      expanded={expanded}
      onClick={() => setExpanded((current) => !current)}
    />
    <section
      id={contentId}
      className="inline-disclosure__content"
      aria-label={label}
      hidden={!expanded}
    >{children}</section>
  </div>;
}
