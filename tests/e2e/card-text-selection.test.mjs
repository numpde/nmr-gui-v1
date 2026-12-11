import assert from "node:assert/strict";
import test from "node:test";
import { seedRecentlySeenWelcome } from "./returning-visitor-fixture.mjs";
import { workspaceBrowsers } from "./workspace-browsers.mjs";

const value = `execution_attempt:${"Wi1m".repeat(20)}36b6`;

for (const browserType of workspaceBrowsers) {
  test(`${browserType.name()}: card and identifier pointer gestures`, { timeout: 60_000 }, async t => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
      page.setDefaultTimeout(5000);
      page.setDefaultNavigationTimeout(15000);
      await seedRecentlySeenWelcome(page);
      await page.goto("http://127.0.0.1:5177/v1b", { waitUntil: "networkidle" });
      await page.getByRole("main", { name: "Workspace", exact: true }).waitFor();
      await page.evaluate(async () => {
        window.identifiers = await import("/tests/e2e/fixtures/opaque-identifier.tsx");
        Object.defineProperty(navigator, "clipboard", { configurable: true,
          value: { writeText: async text => { window.copiedValue = text; } } });
      });
      const card = page.locator("#identifier-card");
      const title = card.getByText("Attempt", { exact: true });
      const identifier = card.locator("button.opaque-identifier__text[aria-expanded]");
      const leading = card.locator(".opaque-identifier-value__leading");
      const activations = () => page.getByLabel("Card activations").textContent();
      const selection = () => page.evaluate(() => window.getSelection().toString());
      async function reset() {
        await page.evaluate(value => {
          window.getSelection().removeAllRanges();
          window.copiedValue = undefined;
          window.identifiers.show(value, "always", 320);
        }, value);
        await identifier.waitFor();
        await page.waitForFunction(() => document.querySelector(".opaque-identifier")?.dataset.compacted === "true");
      }
      async function dragText(locator, reverse = false) {
        const box = await locator.boundingBox();
        assert.ok(box && box.width > 30, "text must have enough space for a selection gesture");
        const left = box.x + 2;
        const right = box.x + Math.min(35, box.width - 2);
        await page.mouse.move(reverse ? right : left, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(reverse ? left : right, box.y + box.height / 2, { steps: 8 });
        await page.mouse.up();
      }
      async function doubleClickTitle() {
        const point = await title.evaluate(element => {
          const range = document.createRange();
          range.selectNodeContents(element);
          const rect = range.getBoundingClientRect();
          return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        });
        await page.mouse.dblclick(point.x, point.y);
      }

      await t.test("single click selects the card", async () => {
        await reset();
        await title.click();
        assert.equal(await activations(), "1");
        assert.equal(await selection(), "");
      });
      await t.test("double click selects a card word", async () => {
        await reset();
        await doubleClickTitle();
        assert.equal(await selection(), "Attempt");
      });
      await t.test("double click does not activate the card twice", async () => {
        await reset();
        await doubleClickTitle();
        assert.equal(await activations(), "1", "the second click must not repeat the card action");
      });
      await t.test("dragging across card text selects it without activating the card", async () => {
        await reset();
        await dragText(title);
        assert.ok((await selection()).length > 0);
        assert.equal(await activations(), "0");
      });
      await t.test("reverse dragging across card text also preserves selection without activating", async () => {
        await reset();
        await dragText(title, true);
        assert.ok((await selection()).length > 0);
        assert.equal(await activations(), "0");
      });
      await t.test("a click after selecting card text still activates the card", async () => {
        await reset();
        await dragText(title);
        assert.ok((await selection()).length > 0);
        await title.click();
        assert.equal(await activations(), "1");
      });
      await t.test("double click on a fact label selects its word and activates only once", async () => {
        await reset();
        const label = card.locator("dt").getByText("Size", { exact: true });
        await label.dblclick();
        assert.equal(await selection(), "Size");
        assert.equal(await activations(), "1");
      });
      await t.test("double click on card background activates only once", async () => {
        await reset();
        await card.dblclick({ position: { x: 5, y: 5 } });
        assert.equal(await activations(), "1");
      });
      for (const initial of ["collapsed", "expanded"]) {
        await t.test(`${initial} identifier: single click toggles without activating the card`, async () => {
          await reset();
          if (initial === "expanded") await identifier.click();
          await identifier.click();
          assert.equal(await identifier.getAttribute("aria-expanded"), initial === "collapsed" ? "true" : "false");
          assert.equal(await activations(), "0");
        });
        await t.test(`${initial} identifier: double click selects text without a second toggle`, async () => {
          await reset();
          if (initial === "expanded") await identifier.click();
          await leading.dblclick();
          assert.ok((await selection()).length > 0, "the browser must select text");
          assert.equal(await identifier.getAttribute("aria-expanded"), initial === "collapsed" ? "true" : "false");
          assert.equal(await activations(), "0");
        });
        await t.test(`${initial} identifier: dragging selects text without toggling or activating`, async () => {
          await reset();
          if (initial === "expanded") await identifier.click();
          await dragText(leading);
          assert.ok((await selection()).length > 0);
          assert.equal(await identifier.getAttribute("aria-expanded"), initial === "collapsed" ? "false" : "true");
          assert.equal(await activations(), "0");
        });
        await t.test(`${initial} identifier: reverse drag selects text without toggling or activating`, async () => {
          await reset();
          if (initial === "expanded") await identifier.click();
          await dragText(leading, true);
          assert.ok((await selection()).length > 0);
          assert.equal(await identifier.getAttribute("aria-expanded"), initial === "collapsed" ? "false" : "true");
          assert.equal(await activations(), "0");
        });
        await t.test(`${initial} identifier: copy returns the complete value independently`, async () => {
          await reset();
          if (initial === "expanded") await identifier.click();
          await card.getByRole("button", { name: "Copy Attempt reference" }).click();
          assert.equal(await page.evaluate(() => window.copiedValue), value);
          assert.equal(await identifier.getAttribute("aria-expanded"), initial === "collapsed" ? "false" : "true");
          assert.equal(await activations(), "0");
        });
      }
      await t.test("keyboard disclosure toggles independently of the card", async () => {
        await reset();
        await identifier.focus();
        await page.keyboard.press("Enter");
        assert.equal(await identifier.getAttribute("aria-expanded"), "true");
        await page.keyboard.press("Space");
        assert.equal(await identifier.getAttribute("aria-expanded"), "false");
        assert.equal(await activations(), "0");
      });
      await t.test("keyboard disclosure works while identifier text is selected", async () => {
        await reset();
        await dragText(leading);
        assert.ok((await selection()).length > 0);
        await identifier.focus();
        await page.keyboard.press("Space");
        assert.equal(await identifier.getAttribute("aria-expanded"), "true");
        assert.equal(await activations(), "0");
      });
      await t.test("the card's keyboard control activates once", async () => {
        await reset();
        await card.getByRole("button", { name: "Open Attempt" }).focus();
        await page.keyboard.press("Enter");
        assert.equal(await activations(), "1");
      });
    } finally {
      await browser.close();
    }
  });
}
