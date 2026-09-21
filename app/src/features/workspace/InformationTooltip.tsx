import "./information-tooltip.css";

export function InformationTooltip({
  description,
  href,
  label,
  tooltipId
}: Readonly<{
  description: string;
  href?: string | undefined;
  label: string;
  tooltipId: string;
}>) {
  const icon = <svg viewBox="0 0 16 16" aria-hidden="true">
    <circle cx="8" cy="8" r="6.25" />
    <path d="M8 7v4" />
    <circle className="column-information__dot" cx="8" cy="4.75" r="0.75" />
  </svg>;

  return <>
    {href === undefined ? (
      <span
        className="column-information__trigger"
        role="img"
        tabIndex={0}
        aria-label={`About ${label}`}
        aria-describedby={tooltipId}
      >{icon}</span>
    ) : (
      <a
        className="column-information__trigger"
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        draggable={false}
        aria-label={`Open information about ${label} in a new tab`}
        aria-describedby={tooltipId}
      >{icon}</a>
    )}
    <span
      className="column-information__tooltip"
      id={tooltipId}
      role="tooltip"
    >{description}</span>
  </>;
}
