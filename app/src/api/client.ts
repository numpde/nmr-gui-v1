import type { ApiRuntimeConfig } from "../config/runtime-config";

export type ApiClient = Readonly<{
  origin: string;
  url(path: `/${string}`): string;
}>;

export function createApiClient(runtimeConfig: ApiRuntimeConfig): ApiClient {
  const origin = runtimeConfig.nmrApiOrigin;
  return Object.freeze({
    origin,
    url(path) {
      return new URL(validateApiPath(path), origin).toString();
    }
  });
}

function validateApiPath(path: `/${string}`): `/${string}` {
  if (!path.startsWith("/") || path.startsWith("//")) {
    throw new Error("API path must be an origin-relative path.");
  }
  if (path.includes("\\") || path.includes("#")) {
    throw new Error("API path must not contain URL authority or fragment syntax.");
  }
  return path;
}
