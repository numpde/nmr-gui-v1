import assert from "node:assert/strict";
import test from "node:test";
import { workspaceBrowsers } from "./workspace-browsers.mjs";

const value = `execution_attempt:${"Wi1m".repeat(20)}36b6`;
for (const browserType of workspaceBrowsers) {
  test(`${browserType.name()}: identifiers truncate responsively without losing or overlapping text`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1200, height: 900 }, hasTouch: true });
      page.setDefaultTimeout(5000);
      page.setDefaultNavigationTimeout(15000);
      await page.goto("http://127.0.0.1:5177/v1b", { waitUntil: "networkidle" });
      await page.evaluate(async () => { window.identifiers = await import("/tests/e2e/fixtures/opaque-identifier.tsx"); });
      await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { configurable: true,
        value: { writeText: async text => { window.copiedValue = text; } } }));
      const show = (text, copy, width, font) => page.evaluate(args => window.identifiers.show(...args), [text, copy, width, font]);
      for (const font of ["Arial, sans-serif", "Georgia, serif"]) {
        await show(value, "always", 320, font);
        const code = page.getByLabel(value, { exact: true });
        assert.equal(await code.textContent(), value);
        const reveal = page.locator(".opaque-identifier .disclosure-button");
        await reveal.waitFor();
        for (const width of [320, 240, 180]) {
          await page.locator(".column-workspace__column").evaluate((element, size) => { element.style.width = `${size}px`; }, width);
          const geometry = await code.evaluate(element => {
            const leading = element.querySelector(".opaque-identifier-value__leading");
            const suffix = element.querySelector(".opaque-identifier-value__trailing");
            const copy = element.closest(".opaque-identifier").querySelector(".copy-value-button");
            const a = leading.getBoundingClientRect(), b = suffix.getBoundingClientRect(), c = copy.getBoundingClientRect();
            return { overflow: leading.scrollWidth > leading.clientWidth, ellipsis: getComputedStyle(leading).textOverflow,
              suffix: suffix.textContent, separated: a.right <= b.left + .5,
              copySeparated: b.right <= c.left + .5 || b.bottom <= c.top + .5,
              contained: b.right <= element.closest("dd").getBoundingClientRect().right + .5 };
          });
          assert.equal(geometry.overflow, true);
          assert.equal(geometry.ellipsis, "ellipsis");
          assert.equal(geometry.suffix, "36b6");
          assert.equal(geometry.separated, true);
          assert.equal(geometry.copySeparated, true);
          assert.equal(geometry.contained, true);
        }
        await page.getByRole("button", { name: "Copy Attempt reference" }).click();
        assert.equal(await page.evaluate(() => window.copiedValue), value);
        await reveal.focus();
        await page.keyboard.press("Enter");
        assert.equal(await reveal.getAttribute("aria-expanded"), "true");
        assert.equal(await code.textContent(), value);
        assert.equal(await code.evaluate(element => element.scrollWidth <= element.clientWidth + 1), true);
        await page.keyboard.press("Space");
        assert.equal(await reveal.getAttribute("aria-expanded"), "false");
        assert.equal(await reveal.evaluate(element => document.activeElement === element), true);
        await reveal.tap();
        assert.equal(await reveal.getAttribute("aria-expanded"), "true");
        await reveal.tap();
        assert.equal(await page.getByLabel("Card activations").textContent(), "0");
      }
      await show(value, "when-compacted", 320);
      await page.getByRole("button", { name: "Copy Attempt reference" }).waitFor();
      await page.setViewportSize({ width: 2600, height: 900 });
      await page.locator(".column-workspace__column").evaluate(element => { element.style.width = "2400px"; });
      await page.evaluate(() => new Promise(requestAnimationFrame));
      assert.equal(await page.locator(".opaque-identifier-value__leading").evaluate(element => element.scrollWidth <= element.clientWidth), true,
        JSON.stringify(await page.locator(".opaque-identifier-value__leading").evaluate(element => ({ text: element.scrollWidth, room: element.clientWidth, parent: element.parentElement.clientWidth, row: element.closest("dd").clientWidth }))));
      await page.getByRole("button", { name: "Copy Attempt reference" }).waitFor({ state: "detached" });
      assert.equal(await page.getByLabel(value, { exact: true }).evaluate(element => {
        const leading = element.firstElementChild;
        return leading.scrollWidth <= leading.clientWidth;
      }), true);
      await page.evaluate(text => window.identifiers.showLinked(text), value);
      const resultLink = page.getByRole("link", { name: `Open Result ${value}` });
      assert.equal(await resultLink.locator("button, summary").count(), 0);
      assert.equal(await resultLink.locator("code").textContent(), value);
      assert.equal(await resultLink.locator("code").evaluate(element => element.scrollWidth <= element.clientWidth + 1), true);
      await show("abcd", "never", 320);
      assert.equal(await page.locator(".opaque-identifier-value__leading").evaluate(element => element.getBoundingClientRect().width), 0);
      await show("job:Wi1m36b6", "when-compacted", 320);
      assert.equal(await page.getByRole("button", { name: "Show full Attempt reference" }).count(), 0);
      await page.setViewportSize({ width: 640, height: 900 });
      await show(`schema:${"🧪".repeat(20)}36b6`, "never", 240);
      await page.getByRole("button", { name: "Show full Attempt reference" }).waitFor();
      await page.evaluate(() => { document.body.style.zoom = "2"; });
      const zoomReveal = page.locator(".opaque-identifier .disclosure-button");
      await zoomReveal.tap();
      assert.equal(await zoomReveal.getAttribute("aria-expanded"), "true");
      assert.equal(await page.locator(".opaque-identifier-value").evaluate(element => element.scrollWidth <= element.clientWidth + 1), true);
      assert.equal(await page.getByRole("button", { name: "Copy Attempt reference" }).count(), 0);
    } finally { await browser.close(); }
  });
}
