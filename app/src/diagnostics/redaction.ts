/** Owns order-independent removal of declared and recognizable diagnostic secrets. */
const REDACTED = "[redacted]";
const HEX_SECRET_RE = /(?:0x)?[0-9a-fA-F]{64}/g;
const HTTP_MESSAGE_SIGNATURE_RE = /\b[A-Za-z][A-Za-z0-9_-]*=:[A-Za-z0-9+/=]+:/g;
const SECRET_HEADER_NAMES = new Set([
  "authorization",
  "signature",
  "signature-input"
]);

type HeaderPreview = Readonly<Record<string, string>>;

/** Remove complete declared secrets before applying generic secret signatures. */
export function redactText(value: string, secrets: readonly string[] = []): string {
  let redacted = value;
  // Whole declared values precede recognizable fragments so fragment
  // replacement cannot destroy a larger match and expose its surrounding text.
  const declaredSecrets = [...new Set(secrets.filter((secret) => secret !== ""))]
    .sort((left, right) => right.length - left.length);
  for (const secret of declaredSecrets) {
    redacted = redacted.split(secret).join(REDACTED);
  }
  return redacted
    .replace(HEX_SECRET_RE, REDACTED)
    .replace(HTTP_MESSAGE_SIGNATURE_RE, REDACTED);
}

/** Redact security headers completely and scrub declared secrets elsewhere. */
export function redactHeaderPreview(
  headers: HeaderPreview,
  secrets: readonly string[] = []
): HeaderPreview {
  return Object.freeze(Object.fromEntries(
    Object.entries(headers).map(([name, value]) => [
      name,
      SECRET_HEADER_NAMES.has(name.toLowerCase())
        ? REDACTED
        : redactText(value, secrets)
    ])
  ));
}
