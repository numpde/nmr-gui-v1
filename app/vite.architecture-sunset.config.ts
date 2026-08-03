import { defineConfig } from "vitest/config";

export default defineConfig({
  cacheDir: "/tmp/vite-architecture-sunset-cache",
  test: {
    environment: "node",
    include: ["tests/architecture-sunset/**/*.{test,spec}.{ts,tsx}"],
    restoreMocks: true
  }
});
