import type { ProviderRef } from "../../api/provider-ref";
import type { AnalysisProviderListItem } from "../../api/analysis-provider-list";

export function providerDisplayName(
  providerRef: ProviderRef,
  provider: Partial<Pick<AnalysisProviderListItem, "displayName" | "providerDescription">> | undefined
): string {
  const trimmedDisplayName = provider?.displayName?.trim();
  const trimmedDescription = provider?.providerDescription?.trim();
  const base = trimmedDisplayName === undefined || trimmedDisplayName.length === 0
    ? providerRef
    : `${trimmedDisplayName} (${providerRef})`;
  return trimmedDescription === undefined || trimmedDescription.length === 0
    ? base
    : `${base} -- ${trimmedDescription}`;
}
