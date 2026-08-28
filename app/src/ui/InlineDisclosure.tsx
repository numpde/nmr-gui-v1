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
    <button
      type="button"
      className="inline-disclosure__toggle"
      aria-label={`${expanded ? "Show less" : "Show more"} ${label}`}
      aria-controls={contentId}
      aria-expanded={expanded}
      onClick={() => setExpanded((current) => !current)}
    >Details</button>
    <section
      id={contentId}
      className="inline-disclosure__content"
      aria-label={label}
      hidden={!expanded}
    >{children}</section>
  </div>;
}
