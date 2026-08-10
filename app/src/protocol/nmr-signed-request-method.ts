export const NMR_SIGNED_REQUEST_METHODS = Object.freeze([
  "GET",
  "DELETE",
  "PATCH",
  "POST",
  "PUT"
] as const);

export type NmrSignedRequestMethod =
  (typeof NMR_SIGNED_REQUEST_METHODS)[number];

export function requireNmrSignedRequestMethod(
  value: unknown
): NmrSignedRequestMethod {
  if (!NMR_SIGNED_REQUEST_METHODS.some((method) => method === value)) {
    throw new Error("Signed request uses an unsupported HTTP method.");
  }
  return value as NmrSignedRequestMethod;
}
