import type { RuntimeConfig } from "../config/runtime-config";

export type ApiClient = {
  origin: string;
  url(path: `/${string}`): string;
};

export function createApiClient(runtimeConfig: RuntimeConfig): ApiClient {
  return {
    origin: runtimeConfig.nmrApiOrigin,
    url(path) {
      return new URL(path, runtimeConfig.nmrApiOrigin).toString();
    }
  };
}
