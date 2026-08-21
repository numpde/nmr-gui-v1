import assert from "node:assert/strict";
import test from "node:test";

import { chromium } from "playwright";

const COLUMN_WORKSPACE_URL = "http://127.0.0.1:8080/v1b";

test("column workspace keeps fixed columns in the scrolling viewport", {
  timeout: 30_000
}, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 700, height: 700 } });
    await page.goto(COLUMN_WORKSPACE_URL, { waitUntil: "networkidle" });

    const columns = page.getByRole("region");
    assert.equal(await columns.count(), 7);
    const narrowWidths = await columns.evaluateAll((elements) =>
      elements.map((element) => element.getBoundingClientRect().width)
    );
    assert.ok(narrowWidths[0] > 0);
    assert.ok(narrowWidths.every((width) => width === narrowWidths[0]));

    await columns.last().evaluate((column) => {
      const card = document.createElement("article");
      card.className = "column-workspace__item";
      card.textContent = `analysis_result:sha256:${"a".repeat(128)}`;
      column.append(card);
    });
    const populatedWidths = await columns.evaluateAll((elements) =>
      elements.map((element) => element.getBoundingClientRect().width)
    );
    assert.deepEqual(populatedWidths, narrowWidths);

    const narrowLayout = await page.evaluate(() => {
      const scrollingElement = document.scrollingElement;
      if (scrollingElement === null) return null;
      scrollingElement.scrollLeft = 100;
      return {
        documentClientWidth: scrollingElement.clientWidth,
        documentScrollWidth: scrollingElement.scrollWidth,
        documentScrollLeft: scrollingElement.scrollLeft
      };
    });
    assert.notEqual(narrowLayout, null);
    assert.ok(narrowLayout.documentScrollWidth > narrowLayout.documentClientWidth);
    assert.ok(narrowLayout.documentScrollLeft > 0);

    await page.setViewportSize({ width: 1000, height: 700 });
    const wideWidths = await columns.evaluateAll((elements) =>
      elements.map((element) => element.getBoundingClientRect().width)
    );
    assert.deepEqual(wideWidths, narrowWidths);
  } finally {
    await browser.close();
  }
});
