import assert from "node:assert/strict";
import test from "node:test";
import { workspaceBrowsers } from "./workspace-browsers.mjs";
import { assertStableLayout } from "./layout-stability.mjs";

for (const browserType of workspaceBrowsers) {
  test(`${browserType.name()}: description save states preserve the composed details layout`, {
    timeout: 30_000
  }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage();
      await page.goto("http://127.0.0.1:5177/v1b", { waitUntil: "networkidle" });
      await page.evaluate(async () => {
        window.descriptionLayout = await import("/tests/e2e/fixtures/description-editor.tsx");
      });
      for (const kind of ["Upload", "Job column", "Job panel"]) {
        for (const width of [16, 28]) {
          const show = (phase) => page.evaluate(({ kind, phase, width }) => {
            window.descriptionLayout.show(kind, phase, width);
          }, { kind, phase, width });
          await show("idle");
          const field = page.getByRole("textbox", { name: kind === "Upload" ? "Upload description" : "Job description", exact: true });
          const anchors = {
            field,
            save: page.getByRole("button", { name: "Save description", exact: true }),
            reset: page.getByRole("button", { name: "Reset to saved description", exact: true }),
            toolbar: page.locator(".description-editor > .detail-card-actions"),
            facts: page.locator(kind === "Job panel" ? "#selected-job-details > dl" : ".detail-summary__facts"),
            surface: page.locator("[data-layout-surface]"),
            following: page.locator("[data-following-content]")
          };
          for (const phase of ["preparing", "running", "idle"]) {
            await assertStableLayout(anchors, () => show(phase), `${kind} ${width}rem ${phase}`);
            assert.equal(await anchors.save.getAttribute("aria-busy"), String(phase !== "idle"));
            const interruptionLabel = phase === "preparing" ? "Cancel preparation"
              : phase === "running" && kind === "Upload" ? "Stop waiting" : null;
            if (interruptionLabel !== null) {
              assert.equal(await page.getByRole("button", { name: interruptionLabel, exact: true }).isVisible(), true);
            }
          }
          // Recreate the reported defect without changing production source:
          // move the real cancellation control onto a new editor row.
          await show("preparing");
          const cancel = page.getByRole("button", { name: "Cancel preparation", exact: true });
          try {
            await assert.rejects(assertStableLayout(anchors, () => cancel.evaluate(button => {
              button.closest(".description-editor").append(button);
            }), `${kind} injected extra row`), /facts moved or resized/);
          } finally {
            await cancel.evaluate(button => {
              button.closest(".description-editor").querySelector(".detail-card-actions").append(button);
            });
          }
        }
      }
    } finally {
      await browser.close();
    }
  });
}
