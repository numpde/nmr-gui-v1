type LabeledReference = Readonly<{
  displayName?: string;
  description?: string;
}>;

export function referenceDisplayLabel(
  id: string,
  labeled: LabeledReference | undefined
): string {
  const trimmedDisplayName = labeled?.displayName?.trim();
  const trimmedDescription = labeled?.description?.trim();
  const base = trimmedDisplayName === undefined || trimmedDisplayName.length === 0
    ? id
    : `${trimmedDisplayName} (${id})`;
  return trimmedDescription === undefined || trimmedDescription.length === 0
    ? base
    : `${base} -- ${trimmedDescription}`;
}
