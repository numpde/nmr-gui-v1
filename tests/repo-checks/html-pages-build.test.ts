import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build, mergeConfig, resolveConfig, type ViteDevServer } from "vite";
import { describe, expect, it, vi } from "vitest";
import config from "../../vite.config";
import { createReviewServer } from "../../scripts/review-server.mjs";

describe("HTML page build policy", () => {
  it("renders providers during builds and rereads catalog changes in development", async () => {
    const root = mkdtempSync(join(tmpdir(), "gui-provider-html-"));
    let server: ViteDevServer | undefined;
    try {
      const shell = '<main><!-- provider-catalog:integrated --><!-- provider-catalog:candidates --><!-- provider-catalog:updated-at --></main>';
      const catalogPath = join(root, "src/features/providers/provider-catalog.json");
      mkdirSync(join(root, "src/features/providers"), { recursive: true });
      writeFileSync(join(root, "providers.html"), shell);
      const catalog = (name: string) => JSON.stringify({
        updatedAt: "2024-01-02T03:04:05Z",
        integrated: [{ name, analysisKinds: ["¹H prediction"], description: "Full provider description", links: [{ text: "Source", url: "https://example.test/" }],
          authors: "Example author", year: "2026", publications: [{ text: "Example journal", url: "https://example.test/paper" }] }],
        candidates: [{ name: "Future method", analysisKinds: [], description: "Candidate description", links: [], authors: null, year: "2026", publications: [] }]
      });
      writeFileSync(catalogPath, catalog("Initial provider"));
      const selected = mergeConfig(config, { root, logLevel: "silent", cacheDir: join(root, ".cache") });
      server = await createReviewServer(selected);
      const initial = await server.transformIndexHtml("/providers.html", shell);
      expect(initial).toContain("<h3>Initial provider</h3>");
      writeFileSync(catalogPath, catalog("Updated provider"));
      const updated = await server.transformIndexHtml("/providers.html", shell);
      expect(updated).toContain("<h3>Updated provider</h3>");
      expect(updated).not.toContain("Initial provider");
      await build(selected);
      const produced = readFileSync(join(root, "dist/providers.html"), "utf8");
      for (const text of ["Updated provider", "¹H prediction", "Full provider description", "https://example.test/", "Future method", "Candidate description",
        "Example author (2026)", "Example journal", "https://example.test/paper", 'datetime="2024-01-02T03:04:05Z"', "2024-01-02 03:04:05 UTC"]) {
        expect(produced).toContain(text);
      }
      expect(produced).not.toContain("<!-- provider-catalog:");
      expect(server.watcher.getWatched()).toEqual({});
    } finally {
      await server?.close();
      rmSync(root, { recursive: true, force: true });
    }
  });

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
