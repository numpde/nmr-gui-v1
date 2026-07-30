import {
  requireBoundedPublicStringExclusionContract
} from "./public-contract-source";

const DISPLAY_NAME = requireBoundedPublicStringExclusionContract(
  "ProviderDirectoryDisplayName"
);
const PROVIDER_DESCRIPTION = requireBoundedPublicStringExclusionContract(
  "ProviderDirectoryDescription"
);
const OFFERING_DESCRIPTION = requireBoundedPublicStringExclusionContract(
  "ProviderOfferingDescription"
);

export type ProviderDirectoryDisplayName = string;
export type ProviderDirectoryDescription = string;
export type ProviderOfferingDescription = string;

export function isProviderDirectoryDisplayName(
  value: unknown
): value is ProviderDirectoryDisplayName {
  return DISPLAY_NAME.matches(value);
}

export function isProviderDirectoryDescription(
  value: unknown
): value is ProviderDirectoryDescription {
  return PROVIDER_DESCRIPTION.matches(value);
}

export function isProviderOfferingDescription(
  value: unknown
): value is ProviderOfferingDescription {
  return OFFERING_DESCRIPTION.matches(value);
}
