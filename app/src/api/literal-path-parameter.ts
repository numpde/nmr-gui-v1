/** Reads a literal path parameter without normalizing or decoding signed request targets. */
export function parseLiteralPathParameter<Value extends string>(
  pathname: string,
  template: string,
  marker: string,
  accepts: (value: unknown) => value is Value
): Value | undefined {
  const markerIndex = template.indexOf(marker);
  if (markerIndex < 0 || template.indexOf(marker, markerIndex + 1) >= 0) {
    throw new Error("Generated API path must contain its parameter exactly once.");
  }
  const prefix = template.slice(0, markerIndex);
  const suffix = template.slice(markerIndex + marker.length);
  if (!pathname.startsWith(prefix) || !pathname.endsWith(suffix)) return undefined;
  const value = pathname.slice(prefix.length, pathname.length - suffix.length);
  return value.includes("%") || !accepts(value) ? undefined : value;
}
