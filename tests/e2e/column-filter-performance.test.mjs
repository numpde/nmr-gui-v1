import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { seedRecentlySeenWelcome } from "./returning-visitor-fixture.mjs";

// Use the same rendered card workload in both directions in the existing
// browser lane; jsdom cannot expose synchronous layout costs.
test("generic column filter restores 60 identifier-rich cards without fitting the entire offscreen list", { timeout: 30_000 }, async context => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    await seedRecentlySeenWelcome(page);
    await page.goto("http://127.0.0.1:5177/v1b", { waitUntil: "networkidle" });
    await page.getByRole("main", { name: "Workspace", exact: true }).waitFor();
    await page.evaluate(async () => {
      const fixture = await import("/tests/e2e/fixtures/opaque-identifier.tsx");
      fixture.showFilteredCollection(60);
    });
    await settle(page);
    assert.equal(await page.locator("article").count(), 60);
    const session = await page.context().newCDPSession(page);
    await session.send("Performance.enable");
    const beforeNarrow = await metrics(session);
    await page.getByRole("combobox", { name: "Filter" }).fill("only-match");
    await settle(page);
    assert.equal(await page.locator("article").count(), 1);
    const beforeClear = await metrics(session);
    const elapsed = await page.evaluate(async () => {
      const start = performance.now();
      document.querySelector('[aria-label="Clear filter"]').click();
      // Do not reward moving visible fitting past the timer. Wait until every
      // identifier in the viewport is fitted before the final paint opportunity.
      await new Promise(resolve => {
        const check = () => {
          const pending = [...document.querySelectorAll('.opaque-identifier[data-measuring="true"]')].some(element => {
            const bounds = element.getBoundingClientRect();
            return bounds.bottom > 0 && bounds.top < innerHeight && bounds.right > 0 && bounds.left < innerWidth;
          });
          if (pending) requestAnimationFrame(check);
          else resolve();
        };
        requestAnimationFrame(check);
      });
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return performance.now() - start;
    });
    await settle(page);
    assert.equal(await page.locator("article").count(), 60);
    const afterClear = await metrics(session);
    const measurement = {
      cardsRestored: 59,
      clearingToPaintMs: Math.round(elapsed),
      narrowing: delta(beforeNarrow, beforeClear),
      clearing: delta(beforeClear, afterClear)
    };
    context.diagnostic(JSON.stringify(measurement));
    // Bound browser work, not host scheduling: the aggregate browser lane runs
    // files concurrently. This allowance covers inserting the restored cards
    // and fitting the visible subset. Timing remains diagnostic, not field INP.
    assert.ok(measurement.clearing.LayoutCount <= 59 * 12,
      `Clearing must not fit every offscreen identifier: ${JSON.stringify(measurement)}`);
    const last = page.locator("article").last();
    await last.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => [...document.querySelectorAll("article:last-child .opaque-identifier")]
      .every(element => element.dataset.measuring !== "true"));
    const identifiers = await last.locator(".opaque-identifier").evaluateAll(elements =>
      elements.map(element => ({ width: element.clientWidth, contentWidth: element.scrollWidth })));
    assert.ok(identifiers.length > 0 && identifiers.every(({ width, contentWidth }) =>
      width > 0 && contentWidth <= width + 1),
      "Cards restored offscreen must fit their visible identifiers when scrolled into view");
  } finally {
    await browser.close();
  }
});

async function settle(page) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function metrics(session) {
  return Object.fromEntries((await session.send("Performance.getMetrics")).metrics.map(({ name, value }) => [name, value]));
}

function delta(before, after) {
  return Object.fromEntries(["LayoutCount", "RecalcStyleCount", "LayoutDuration", "RecalcStyleDuration", "ScriptDuration"]
    .map(name => [name, Number((after[name] - before[name]).toFixed(6))]));
}
