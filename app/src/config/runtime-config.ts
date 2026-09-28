/**
 * Owns validation of deployment-owned values before the application mounts.
 * API request construction deliberately receives only this projection.
 */
export type ApiRuntimeConfig = Readonly<{
  nmrApiOrigin: string;
}>;

export type RuntimeConfig = ApiRuntimeConfig &
  Readonly<{
    /** Exact admitted build commit, or null when no immutable revision was proven. */
    sourceCommit: string | null;
  }>;

const INVALID_ORIGIN_MESSAGE =
  "Runtime config nmrApiOrigin must use a canonical HTTP(S) origin with lowercase DNS, IPv4, or [::1].";
const FULL_GIT_OBJECT_ID_RE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

declare global {
  interface Window {
    __NMR_GUI_RUNTIME_CONFIG__?: {
      nmrApiOrigin?: unknown;
      sourceCommit?: unknown;
    };
  }
}

function validateSourceCommit(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value === "string" && FULL_GIT_OBJECT_ID_RE.test(value)) {
    return value;
  }

  throw new Error(
    "Runtime config sourceCommit must be null or a full lowercase hexadecimal Git object ID."
  );
}

function validateHttpOrigin(value: unknown): string {
  if (typeof value !== "string") {
    throw new Error(INVALID_ORIGIN_MESSAGE);
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(INVALID_ORIGIN_MESSAGE);
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username !== "" ||
    url.password !== "" ||
    url.pathname !== "/" ||
    url.search !== "" ||
    url.hash !== "" ||
    url.origin !== value ||
    !isCanonicalSupportedHost(url.hostname)
  ) {
    throw new Error(INVALID_ORIGIN_MESSAGE);
  }

  return value;
}

function isCanonicalSupportedHost(hostname: string): boolean {
  if (hostname === "[::1]") {
    return true;
  }
  if (/^[0-9.]+$/.test(hostname)) {
    const octets = hostname.split(".");
    return (
      octets.length === 4 &&
      octets.every(
        (octet) =>
          /^(?:0|[1-9][0-9]{0,2})$/.test(octet) && Number(octet) <= 255
      )
    );
  }
  if (hostname.length > 253 || !/^[a-z0-9.-]+$/.test(hostname)) {
    return false;
  }
  const labels = hostname.split(".");
  const finalLabel = labels.at(-1) ?? "";
  return (
    !finalLabel.startsWith("0x") &&
    /[a-z]/.test(finalLabel) &&
    labels.every(
      (label) =>
        label.length >= 1 &&
        label.length <= 63 &&
        /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)
    )
  );
}

/** Validate and freeze the config generated before the application bundle loads. */
export function readRuntimeConfig(): RuntimeConfig {
  const rawConfig = window.__NMR_GUI_RUNTIME_CONFIG__;
  if (rawConfig === undefined) {
    throw new Error("Missing runtime config.");
  }

  return validateRuntimeConfig(rawConfig);
}

/** Admit the same deployment data for initial bootstrap and update checks. */
export function validateRuntimeConfig(rawConfig: unknown): RuntimeConfig {
  if (rawConfig === null || typeof rawConfig !== "object") {
    throw new Error("Runtime config must be an object.");
  }
  const config = rawConfig as Record<string, unknown>;
  return Object.freeze({
    nmrApiOrigin: validateHttpOrigin(config.nmrApiOrigin),
    sourceCommit: validateSourceCommit(config.sourceCommit)
  });
}
