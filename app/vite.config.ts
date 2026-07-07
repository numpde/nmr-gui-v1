import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    include: ["../tests/{unit,repo-checks}/**/*.{test,spec}.{ts,tsx}"],
    restoreMocks: true
  }
});
