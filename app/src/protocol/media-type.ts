export function isMediaType(value: string | null, expected: string): boolean {
  return mediaTypeEssence(value) === expected.toLowerCase();
}

function mediaTypeEssence(value: string | null): string | undefined {
  return value?.split(";", 1)[0]?.trim().toLowerCase();
}
