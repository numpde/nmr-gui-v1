import { providerDescriptionLink } from "./provider-description-link";

export function ProviderInfo({
  description,
  label,
  tooltipId
}: Readonly<{
  description: string;
  label: string;
  tooltipId: string;
}>) {
  const href = providerDescriptionLink(description);
  const icon = <svg viewBox="0 0 16 16" aria-hidden="true">
    <circle cx="8" cy="8" r="6.25" />
    <path d="M8 7v4" />
    <circle
      className="column-provider-card__info-dot"
      cx="8"
      cy="4.75"
      r="0.75"
    />
  </svg>;

  return <>
    {href === undefined ? (
      <span
        className="column-provider-card__info"
        role="img"
        tabIndex={0}
        aria-label={`About ${label}`}
        aria-describedby={tooltipId}
      >{icon}</span>
    ) : (
      <a
        className="column-provider-card__info"
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        draggable={false}
        aria-label={`Open information about ${label} in a new tab`}
        aria-describedby={tooltipId}
      >{icon}</a>
    )}
    <span
      className="column-provider-card__tooltip"
      id={tooltipId}
      role="tooltip"
    >{description}</span>
  </>;
}
