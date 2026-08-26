import { useId, useState, type ReactNode } from "react";

import { ColumnDisclosureButton } from "./ColumnDisclosureButton";

export function ColumnInlineDisclosure({
  label,
  className,
  children
}: Readonly<{
  label: string;
  className?: string;
  children: ReactNode;
}>) {
  const [expanded, setExpanded] = useState(false);
  const contentId = useId();

  return <div className="column-inline-disclosure">
    <ColumnDisclosureButton
      label={`${expanded ? "Show less" : "Show more"} ${label}`}
      text={expanded ? "Less" : "More"}
      controls={contentId}
      expanded={expanded}
      onClick={() => setExpanded((current) => !current)}
    />
    <section
      id={contentId}
      className={`column-inline-disclosure__content${
        className === undefined ? "" : ` ${className}`
      }`}
      aria-label={label}
      hidden={!expanded}
    >{children}</section>
  </div>;
}
