// A capture serves one fixed source snapshot, so it needs neither watching nor HMR.
import { createServer } from "vite";

export function createReviewServer(config) {
  return createServer({ ...config, server: {
    host: "127.0.0.1", port: 5177, strictPort: true, fs: { allow: [config.root, "/work"] },
    hmr: false,
  }, plugins: [...(config.plugins ?? []), {
    name: "review-without-watching",
    // Vite drops inline null while merging a config file. Set the resolved
    // option before it constructs the watcher, preserving the no-watch value.
    configResolved(resolved) { resolved.server.watch = null; },
  }] });
}
