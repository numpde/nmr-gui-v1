const REDACTED = "[redacted]";
const HEX_SECRET_RE = /(?:0x)?[0-9a-fA-F]{64}/g;
const HTTP_MESSAGE_SIGNATURE_RE = /\b[A-Za-z][A-Za-z0-9_-]*=:[A-Za-z0-9+/=]+:/g;
const SECRET_HEADER_NAMES = new Set([
  "authorization",
  "signature",
  "signature-input"
]);

type HeaderPreview = Readonly<Record<string, string>>;

export function redactText(value: string, secrets: readonly string[] = []): string {
  let redacted = value
    .replace(HEX_SECRET_RE, REDACTED)
    .replace(HTTP_MESSAGE_SIGNATURE_RE, REDACTED);
  for (const secret of secrets) {
    if (secret !== "") {
      redacted = redacted.split(secret).join(REDACTED);
    }
  }
  return redacted;
}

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
