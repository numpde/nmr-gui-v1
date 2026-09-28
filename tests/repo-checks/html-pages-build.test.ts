import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build, mergeConfig, resolveConfig } from "vite";
import { describe, expect, it, vi } from "vitest";
import config from "../../vite.config";

describe("HTML page build policy", () => {
  it.each([["index.html", "about.html"], ["index.html", "future.html"]])(
    "builds every page in the selected root with one actual build timestamp: %j",
    async (first, second) => {
      const root = mkdtempSync(join(tmpdir(), "gui-html-pages-"));
      const builtAt = "2032-04-05T06:07:08.000Z";
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(builtAt));
      try {
        for (const page of [first, second]) {
          writeFileSync(join(root, page), `<h1>${page}</h1><script type="module">document.body.dataset.builtAt = __NMR_GUI_BUILT_AT__;</script>`);
        }
        const selected = mergeConfig(config, { root, logLevel: "silent", cacheDir: join(root, ".cache") });
        await build(selected);
        for (const page of [first, second]) expect(readFileSync(join(root, "dist", page), "utf8")).toContain(`<h1>${page}</h1>`);
        const assets = join(root, "dist", "assets");
        const scripts = readdirSync(assets).filter(file => file.endsWith(".js"))
          .map(file => readFileSync(join(assets, file), "utf8")).join("\n");
        expect(scripts).toContain(builtAt);
        expect(scripts).not.toContain("__NMR_GUI_BUILT_AT__");
        const development = await resolveConfig(selected, "serve");
        expect(development.define?.__NMR_GUI_BUILT_AT__).toBe("null");
      } finally {
        vi.useRealTimers();
        rmSync(root, { recursive: true, force: true });
      }
    }
  );
});
