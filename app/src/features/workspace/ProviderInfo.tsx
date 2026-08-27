import { InformationTooltip } from "./InformationTooltip";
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
  return <InformationTooltip
    description={description}
    href={providerDescriptionLink(description)}
    label={label}
    tooltipId={tooltipId}
  />;
}
