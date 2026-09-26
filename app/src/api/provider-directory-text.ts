import { validateProviderDirectoryDescription } from "../generated/nmr-api/validator-validateProviderDirectoryDescription.js";
import { validateProviderDirectoryDisplayName } from "../generated/nmr-api/validator-validateProviderDirectoryDisplayName.js";
import { validateProviderOfferingDescription } from "../generated/nmr-api/validator-validateProviderOfferingDescription.js";

export type ProviderDirectoryDisplayName = string;
export type ProviderDirectoryDescription = string;
export type ProviderOfferingDescription = string;

export function isProviderDirectoryDisplayName(
  value: unknown
): value is ProviderDirectoryDisplayName {
  return validateProviderDirectoryDisplayName(value);
}

export function isProviderDirectoryDescription(
  value: unknown
): value is ProviderDirectoryDescription {
  return validateProviderDirectoryDescription(value);
}

export function isProviderOfferingDescription(
  value: unknown
): value is ProviderOfferingDescription {
  return validateProviderOfferingDescription(value);
}
