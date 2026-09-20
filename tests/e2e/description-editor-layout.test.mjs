import assert from "node:assert/strict";
import test from "node:test";
import { workspaceBrowsers } from "./workspace-browsers.mjs";

for (const browserType of workspaceBrowsers) {
  test(`${browserType.name()}: saving descriptions preserves field, toolbar and following content positions`, {
    timeout: 30_000
  }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage();
      await page.goto("http://127.0.0.1:5177/v1b", { waitUntil: "networkidle" });
      await page.evaluate(async () => {
        window.descriptionLayout = await import("/tests/e2e/fixtures/description-editor.tsx");
      });
      for (const kind of ["Upload", "Job"]) {
        for (const width of [16, 28]) {
          let rest;
          for (const phase of ["idle", "preparing", "running", "idle"]) {
            await page.evaluate(({ kind, phase, width }) => {
              window.descriptionLayout.show(kind, phase, width);
            }, { kind, phase, width });
            const geometry = await page.evaluate(() => {
              const rect = (selector) => {
                const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect();
                return { x, y, width, height };
              };
              return {
                field: rect("textarea"),
                save: rect('[aria-label="Save description"]'),
                reset: rect('[aria-label="Reset to saved description"]'),
                following: rect("[data-following-content]"),
                card: rect(".detail-card")
              };
            });
            rest ??= geometry;
            assert.deepEqual(geometry, rest, `${kind} ${width}rem ${phase}: save state moved the layout`);
            const interruptionLabel = phase === "preparing" ? "Cancel preparation"
              : phase === "running" && kind === "Upload" ? "Stop waiting" : null;
            if (interruptionLabel !== null) {
              const button = page.getByRole("button", { name: interruptionLabel, exact: true });
              const box = await button.boundingBox();
              assert.equal(box.y, geometry.save.y, "Interruption stays in the existing action row");
              assert.ok(box.x + box.width <= geometry.card.x + geometry.card.width);
            }
          }
        }
      }
    } finally {
      await browser.close();
    }
  });
}
