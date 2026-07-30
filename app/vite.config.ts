import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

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

export default defineConfig({
  cacheDir: "/tmp/vite-cache",
  plugins: [react()],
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
    // Repo-checks are filesystem/shape tests. Browser-like unit tests should
    // opt into jsdom at the test file boundary instead of making DOM globals
    // available to every test lane.
    environment: "node",
    include: ["tests/{unit,repo-checks}/**/*.{test,spec}.{ts,tsx}"],
    restoreMocks: true
  }
});
