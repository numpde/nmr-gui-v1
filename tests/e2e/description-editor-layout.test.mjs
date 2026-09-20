import assert from "node:assert/strict";
import test from "node:test";
import { workspaceBrowsers } from "./workspace-browsers.mjs";
import { assertStableLayout } from "./layout-stability.mjs";
import { assertForegroundContrast } from "./foreground-contrast.mjs";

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
          if (kind !== "Job panel") {
            await show("idle");
            const label = kind === "Upload" ? "Additional Upload details" : "Additional Job details";
            const disclosure = page.getByRole("button", { name: label, exact: true });
            assert.equal(await disclosure.innerText(), "");
            assert.equal(await disclosure.getAttribute("title"), label);
            assert.equal(await disclosure.locator("svg").getAttribute("aria-hidden"), "true");
            assert.equal(await disclosure.evaluate(button =>
              getComputedStyle(button.querySelector("svg")).stroke === getComputedStyle(button).color
            ), true);
            assert.deepEqual(await disclosure.evaluate(button => {
              const rect = button.getBoundingClientRect();
              return { width: rect.width, height: rect.height };
            }), { width: 32, height: 32 });
            await disclosure.focus();
            for (const [key, expanded] of [["Space", "true"], ["Enter", "false"]]) {
              await assertStableLayout({ disclosure }, () => disclosure.press(key), `${kind} ${width}rem disclosure`);
              assert.equal(await disclosure.getAttribute("aria-expanded"), expanded);
              assert.equal(await disclosure.innerText(), "");
              assert.equal(await disclosure.evaluate(button => document.activeElement === button), true);
              const controlled = await disclosure.getAttribute("aria-controls");
              assert.equal(await page.locator(`[id="${controlled}"]`).isVisible(), expanded === "true");
            }
            assert.equal(await disclosure.evaluate(button => button.scrollWidth <= button.clientWidth), true);
            for (const dark of [false, true]) {
              await page.evaluate(dark => document.body.classList.toggle("dark-mode", dark), dark);
              await page.mouse.move(0, 0);
              const background = await disclosure.evaluate(button => getComputedStyle(button).backgroundColor);
              await disclosure.hover();
              assert.equal(await disclosure.evaluate(button => getComputedStyle(button).backgroundColor), background);
              if (dark && kind === "Upload" && width === 16) {
                await disclosure.evaluate(button => { button.style.backgroundColor = "var(--color-button-hover-bg)"; });
                try {
                  await assert.rejects(assertForegroundContrast(disclosure, 3), /Foreground contrast is/);
                } finally {
                  await disclosure.evaluate(button => { button.style.removeProperty("background-color"); });
                }
              }
              await assertForegroundContrast(disclosure, 3);
              await page.mouse.down();
              try {
                assert.equal(await disclosure.evaluate(button => getComputedStyle(button).backgroundColor), background);
                await assertForegroundContrast(disclosure, 3);
              } finally {
                await page.mouse.up();
              }
              if (await disclosure.getAttribute("aria-expanded") === "true") await disclosure.press("Enter");
            }
            await page.evaluate(() => document.body.classList.remove("dark-mode"));
          }
        }
      }
    } finally {
      await browser.close();
    }
  });
}
