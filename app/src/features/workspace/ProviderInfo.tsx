import { InformationButton } from "./InformationButton";
import { providerDescriptionLink } from "./provider-description-link";

export function ProviderInfo({
  description,
  label
}: Readonly<{
  description: string;
  label: string;
}>) {
  return <InformationButton
    description={description}
    href={providerDescriptionLink(description)}
    label={label}
  />;
}
