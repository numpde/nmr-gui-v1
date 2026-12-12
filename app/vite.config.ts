import react from "@vitejs/plugin-react";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { ViteUserConfig } from "vitest/config";
import { renderProviderCatalog } from "./src/features/providers/render";

const guiTopology = process.env.NMR_GUI_TOPOLOGY;
const apiOrigin = process.env.NMR_API_ORIGIN;
if (
  guiTopology !== undefined &&
  guiTopology !== "dev-local" &&
  guiTopology !== "dev"
) {
  throw new Error(
    "NMR_GUI_TOPOLOGY must be dev-local or dev when Vite exposes a topology marker."
  );
}

export default {
  cacheDir: "/tmp/vite-cache",
  define: { __NMR_GUI_BUILT_AT__: "null" },
  // Native imports still load dependencies; keep the optional legacy preload
  // polyfill from becoming a shared dependency ahead of the startup boundary.
  build: { modulePreload: { polyfill: false } },
  plugins: [react(), {
    name: "provider-catalog-html",
    transformIndexHtml: {
      order: "pre",
      handler(html, context) {
        if (!context.filename.endsWith("/providers.html")) return html;
        const catalogPath = resolve(dirname(context.filename), "src/features/providers/provider-catalog.json");
        return renderProviderCatalog(html, JSON.parse(readFileSync(catalogPath, "utf8")));
      }
    }
  }, {
    name: "standalone-scripts",
    apply: "build",
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "src/theme.js",
        source: readFileSync(new URL("./src/theme.js", import.meta.url), "utf8")
      });
      this.emitFile({
        type: "asset",
        fileName: "src/startup-guard.js",
        source: readFileSync(new URL("./src/startup-guard.js", import.meta.url), "utf8")
      });
      this.emitFile({
        type: "asset",
        fileName: "src/debug/click-map.js",
        source: readFileSync(new URL("./src/debug/click-map.js", import.meta.url), "utf8")
      });
    }
  }, {
    name: "application-html-pages",
    config(config, { command }) {
      if (command !== "build") return;
      // Build every HTML page in the selected root, including fixture roots.
      const root = resolve(config.root ?? process.cwd());
      const input = readdirSync(root).filter(file => file.endsWith(".html"))
        .map(file => resolve(root, file));
      return {
        define: { __NMR_GUI_BUILT_AT__: JSON.stringify(new Date().toISOString()) },
        build: { rollupOptions: { input } }
      };
    }
  }],
  // Result post-processing reaches OpenChemLib through a Worker only after a
  // matching result opens; pre-optimize it so first use does not reload Vite.
  optimizeDeps: {
    include: ["openchemlib"]
  },
  server: {
    ...(apiOrigin !== undefined
      ? { allowedHosts: [new URL(apiOrigin).hostname] }
      : {}),
    fs: {
      allow: ["/app", "/repo"]
    },
    host: "127.0.0.1",
    ...(guiTopology !== undefined
      ? { headers: { "X-Nmr-Gui-Topology": guiTopology } }
      : {})
  },
  test: {
    setupFiles: ["tests/unit/setup-theme.ts"],
    // Bound contention on shared hosts without extending interaction deadlines.
    maxWorkers: 2,
    // Repo-checks are filesystem/shape tests. Browser-like unit tests should
    // opt into jsdom at the test file boundary instead of making DOM globals
    // available to every test lane.
    environment: "node",
    include: ["tests/{unit,repo-checks}/**/*.{test,spec}.{ts,tsx}"],
    restoreMocks: true
  }
} satisfies ViteUserConfig;
