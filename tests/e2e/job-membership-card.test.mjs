import { seedRecentlySeenWelcome } from "./returning-visitor-fixture.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { assertSymbolAligned } from "./symbol-alignment.mjs";
import { workspaceBrowsers } from "./workspace-browsers.mjs";

for (const browserType of workspaceBrowsers) {
  test(`${browserType.name()}: membership cards share the checkbox action only in selection mode`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 420, height: 760 } });
      await seedRecentlySeenWelcome(page);
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.goto("http://127.0.0.1:5177/v1b", { waitUntil: "networkidle" });
      await page.getByRole("main", { name: "Workspace", exact: true }).waitFor();
      await page.evaluate(async () => { window.membershipFixture = await import("/tests/e2e/fixtures/job-membership-card.tsx"); });
      const show = (noun, editing = true, disabled = false) => page.evaluate(args => window.membershipFixture.show(...args), [noun, editing, disabled]);
      for (const noun of ["provider", "upload"]) {
        await show(noun);
        const body = page.getByText("Offering description", { exact: true });
        const card = page.locator("#selection-fixture");
        const checkbox = page.getByRole("checkbox");
        const changes = page.getByLabel("Membership changes");
        assert.equal(await body.evaluate(element => getComputedStyle(element).cursor), "pointer");
        assert.equal(await card.locator(":scope > [data-card-activation]").count(), 0);
        const bounds = await card.boundingBox();
        await card.click({ position: { x: 10, y: bounds.height - 8 } });
        assert.equal(await checkbox.isChecked(), true);
        assert.equal(await checkbox.evaluate(element => document.activeElement === element), true);
        assert.equal(await changes.textContent(), "1");
        await checkbox.press("Space");
        assert.equal(await checkbox.isChecked(), false);
        assert.equal(await changes.textContent(), "2");
        await page.getByText("Attached", { exact: true }).click();
        assert.equal(await checkbox.isChecked(), true);
        assert.equal(await changes.textContent(), "3");
        await page.getByRole("button", { name: "Information" }).click();
        await page.getByRole("link", { name: "Documentation" }).click();
        assert.equal(await changes.textContent(), "3");
        assert.equal(await page.getByLabel("Information opened").textContent(), "1");
        assert.equal(await page.getByLabel("Details opened").textContent(), "0");
        const box = await body.boundingBox();
        await page.mouse.move(box.x + 3, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width - 3, box.y + box.height / 2, { steps: 8 });
        await page.mouse.up();
        assert.equal(await changes.textContent(), "3", "Selecting text must not toggle membership");
        if (noun === "upload") {
          await page.getByRole("button", { name: "Show Upload details" }).click();
          assert.equal(await page.getByLabel("Details opened").textContent(), "1");
          assert.equal(await changes.textContent(), "3");
        }
        await show(noun, true, true);
        assert.equal(await body.evaluate(element => getComputedStyle(element).cursor), "default");
        await body.click();
        assert.equal(await checkbox.isDisabled(), true);
        assert.equal(await changes.textContent(), "0");
        await show(noun, false);
        assert.equal(await checkbox.count(), 0, "unattached membership is hidden outside selection");
        assert.equal(await page.getByText("Attached", { exact: true }).count(), 0);
        if (noun === "provider") assert.notEqual(await body.evaluate(element => getComputedStyle(element).cursor), "pointer");
        await body.click();
        assert.equal(await changes.textContent(), "0");
        assert.equal(await page.getByLabel("Details opened").textContent(), noun === "upload" ? "1" : "0");
      }
      for (const editing of [true, false]) {
        for (const size of [16, 24, 32]) {
          await page.evaluate(editing => window.membershipFixture.show("upload", editing, false,
            { initialSelected: true }), editing);
          await page.locator("#selection-fixture").evaluate((card, size) => {
            card.style.fontSize = `${size}px`;
          }, size);
          await page.evaluate(async () => {
            await document.fonts.ready;
            await new Promise(requestAnimationFrame);
            await new Promise(requestAnimationFrame);
          });
          const checkbox = page.getByRole("checkbox");
          const bounds = await checkbox.boundingBox();
          assert.ok(Math.abs(bounds.width - size) <= 1 && Math.abs(bounds.height - size) <= 1,
            `native checkbox must scale with ${size}px surrounding text: ${bounds.width} × ${bounds.height}`);
          await assertSymbolAligned(page.getByText("Attached", { exact: true }), checkbox);
          assert.equal(await checkbox.isDisabled(), !editing);
        }
      }
      for (const loading of [true, false]) {
        await page.evaluate(loading => window.membershipFixture.show("upload", false, false, { loading, unknown: true }), loading);
        const indicator = page.locator('[data-status-mark]');
        assert.equal(await indicator.getAttribute("data-status-mark"), loading ? "progress" : "unknown");
        // This contract applies to every state label, regardless of its wording.
        assert.equal(await page.locator(".column-workspace__state-label").count(), 1);
        for (const label of await page.locator(".column-workspace__state-label").all()) {
          const presentation = await label.evaluate(element => {
            const style = getComputedStyle(element);
            const rect = element.getBoundingClientRect();
            return { text: element.textContent.trim(), width: rect.width, height: rect.height,
              clipped: style.overflow === "hidden" && style.clip !== "auto" };
          });
          assert.ok(presentation.text.length > 0, "symbol must retain its nonvisual description");
          assert.ok(presentation.width <= 1 && presentation.height <= 1 && presentation.clipped,
            "state descriptions must not become visible transient labels");
        }
      }
      assert.deepEqual(errors, []);
    } finally { await browser.close(); }
  });
}
