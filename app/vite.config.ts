import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  cacheDir: "/tmp/vite-cache",
  plugins: [react()],
  server: {
    fs: {
      allow: ["/app", "/repo"]
    },
    host: "127.0.0.1"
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
