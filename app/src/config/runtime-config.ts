export type RuntimeConfig = {
  nmrApiOrigin: string;
};

declare global {
  interface Window {
    __NMR_GUI_RUNTIME_CONFIG__?: {
      nmrApiOrigin?: unknown;
    };
  }
}

function validateHttpOrigin(value: unknown): string {
  if (typeof value !== "string") {
    throw new Error("Runtime config nmrApiOrigin must be an HTTP(S) origin.");
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Runtime config nmrApiOrigin must be an HTTP(S) origin.");
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username !== "" ||
    url.password !== "" ||
    url.pathname !== "/" ||
    url.search !== "" ||
    url.hash !== ""
  ) {
    throw new Error("Runtime config nmrApiOrigin must be an HTTP(S) origin.");
  }

  return url.origin;
}

export function readRuntimeConfig(): RuntimeConfig {
  const rawConfig = window.__NMR_GUI_RUNTIME_CONFIG__;
  if (rawConfig === undefined) {
    throw new Error("Missing runtime config.");
  }

  return {
    nmrApiOrigin: validateHttpOrigin(rawConfig.nmrApiOrigin)
  };
}
