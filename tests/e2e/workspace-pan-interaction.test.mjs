import { seedRecentlySeenWelcome } from "./returning-visitor-fixture.mjs";
import assert from "node:assert/strict";
import test from "node:test";

import { chromium } from "playwright";

const COLUMN_WORKSPACE_URL = "http://127.0.0.1:8080/v1b";

test("workspace separates native selection, mouse panning, and touch scrolling", {
  timeout: 30_000
}, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 700, height: 700 } });
    await seedRecentlySeenWelcome(page);
    await page.goto(COLUMN_WORKSPACE_URL, { waitUntil: "networkidle" });

    const setup = await page.evaluate(() => {
      const background = document.querySelector(
        ".column-workspace__content[data-horizontal-pan-background]"
      );
      const viewport = document.querySelector(".column-workspace-viewport");
      if (
        !(background instanceof HTMLElement) ||
        !(viewport instanceof HTMLElement)
      ) throw new Error("Workspace pan surface is missing.");

      const card = document.createElement("article");
      const text = document.createElement("span");
      text.textContent = "Selectable card text";
      card.append(text);
      background.prepend(card);

      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(text);
      selection?.removeAllRanges();
      selection?.addRange(range);

      const bounds = background.getBoundingClientRect();
      const point = { x: bounds.right - 12, y: bounds.bottom - 12 };
      if (document.elementFromPoint(point.x, point.y) !== background) {
        throw new Error("Workspace background probe is obstructed.");
      }
      return {
        hasSelection: selection?.isCollapsed === false,
        point,
        scrollLeft: viewport.scrollLeft
      };
    });
    assert.equal(setup.hasSelection, true);

    await page.mouse.click(setup.point.x, setup.point.y);
    assert.deepEqual(await workspaceInteractionState(page), {
      panning: false,
      scrollLeft: setup.scrollLeft,
      selectionCollapsed: true
    });

    await page.mouse.move(setup.point.x, setup.point.y);
    await page.mouse.down();
    await page.mouse.move(setup.point.x - 80, setup.point.y);
    await page.mouse.up();
    const afterPan = await workspaceInteractionState(page);
    assert.equal(afterPan.panning, false);
    assert.ok(afterPan.scrollLeft > setup.scrollLeft);

    const edgePoint = await page.evaluate(() => {
      const viewport = document.querySelector(".column-workspace-viewport");
      if (!(viewport instanceof HTMLElement)) {
        throw new Error("Workspace viewport is missing.");
      }
      const bounds = viewport.getBoundingClientRect();
      const point = { x: bounds.left + 2, y: bounds.bottom - 12 };
      const target = document.elementFromPoint(point.x, point.y);
      if (!target?.hasAttribute("data-horizontal-pan-background")) {
        throw new Error("Workspace edge pan probe is obstructed.");
      }
      return point;
    });
    await page.getByText("Selectable card text").evaluate((text) => {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(text);
      selection?.removeAllRanges();
      selection?.addRange(range);
    });
    await page.mouse.move(edgePoint.x, edgePoint.y);
    await page.mouse.down();
    await page.locator(".column-workspace-viewport").evaluate((viewport) => {
      viewport.scrollLeft = 100;
    });
    await page.mouse.move(edgePoint.x - 4, edgePoint.y);
    await page.mouse.move(edgePoint.x + 40, edgePoint.y);
    await page.mouse.up();
    const afterEdgePan = await workspaceInteractionState(page);
    assert.ok(afterEdgePan.scrollLeft < 100);
    assert.equal(afterEdgePan.selectionCollapsed, true);

    await page.mouse.move(edgePoint.x, edgePoint.y);
    await page.mouse.down();
    await page.locator(".column-workspace-viewport").evaluate((viewport) => {
      viewport.scrollLeft = 100;
    });
    await page.mouse.move(edgePoint.x - 4, edgePoint.y);
    await page.mouse.up();
    await page.mouse.move(edgePoint.x + 40, edgePoint.y);
    const afterReleasedReentry = await workspaceInteractionState(page);
    assert.equal(afterReleasedReentry.panning, false);
    assert.equal(afterReleasedReentry.scrollLeft, 100);

    const touchContext = await browser.newContext({
      hasTouch: true,
      isMobile: true,
      viewport: { width: 390, height: 844 }
    });
    const touchPage = await touchContext.newPage();
    await seedRecentlySeenWelcome(touchPage);
    await touchPage.goto(COLUMN_WORKSPACE_URL, { waitUntil: "networkidle" });
    const touchStart = await touchPage.evaluate(() => {
      const background = document.querySelector(
        ".column-workspace__content[data-horizontal-pan-background]"
      );
      const viewport = document.querySelector(".column-workspace-viewport");
      if (
        !(background instanceof HTMLElement) ||
        !(viewport instanceof HTMLElement)
      ) throw new Error("Workspace touch pan surface is missing.");
      const bounds = background.getBoundingClientRect();
      const point = { x: bounds.right - 24, y: bounds.bottom - 24 };
      if (document.elementFromPoint(point.x, point.y) !== background) {
        throw new Error("Workspace touch pan probe is obstructed.");
      }
      window.__sawCustomPanning = false;
      new MutationObserver((records) => {
        if (records.some((record) => record.oldValue === null)) {
          window.__sawCustomPanning = true;
        }
      }).observe(viewport, {
        attributeFilter: ["data-panning"],
        attributeOldValue: true
      });
      return point;
    });
    const cdp = await touchContext.newCDPSession(touchPage);
    await dispatchTouch(cdp, "touchStart", touchStart.x, touchStart.y);
    await dispatchTouch(cdp, "touchMove", touchStart.x - 40, touchStart.y);
    await dispatchTouch(cdp, "touchMove", touchStart.x - 120, touchStart.y);
    await dispatchTouch(cdp, "touchMove", touchStart.x - 200, touchStart.y);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: []
    });
    await touchPage.waitForFunction(() => {
      const viewport = document.querySelector(".column-workspace-viewport");
      return viewport instanceof HTMLElement && viewport.scrollLeft > 0;
    });
    assert.deepEqual(await touchPage.evaluate(() => {
      const viewport = document.querySelector(".column-workspace-viewport");
      return {
        panning: viewport?.hasAttribute("data-panning"),
        sawCustomPanning: window.__sawCustomPanning
      };
    }), { panning: false, sawCustomPanning: false });
    await touchContext.close();
  } finally {
    await browser.close();
  }
});

async function workspaceInteractionState(page) {
  return page.evaluate(() => {
    const viewport = document.querySelector(".column-workspace-viewport");
    return {
      panning: viewport?.hasAttribute("data-panning"),
      scrollLeft: viewport?.scrollLeft,
      selectionCollapsed: window.getSelection()?.isCollapsed
    };
  });
}

async function dispatchTouch(cdp, type, x, y) {
  await cdp.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: [{ x, y }]
  });
}


test("mirrored scrollbar gutter pans while the native scrollbar retains its drag", { timeout: 30_000 }, async () => {
  // Exercise native scrollbar hit testing instead of hiding the scrollbars.
  const browser = await chromium.launch({ ignoreDefaultArgs: ["--hide-scrollbars"] });
  try {
    const page = await browser.newPage({ viewport: { width: 700, height: 700 } });
    await seedRecentlySeenWelcome(page);
    await page.goto(COLUMN_WORKSPACE_URL, { waitUntil: "networkidle" });
    const gutters = await page.evaluate(() => {
      const viewport = document.querySelector(".column-workspace-viewport");
      viewport.scrollLeft = 0;
      const body = document.querySelector('[data-workspace-column="projects"] .column-workspace__body');
      const spacer = document.createElement("div");
      spacer.style.height = "2000px";
      body.querySelector(".column-workspace__content").append(spacer);
      body.scrollTop = 0;
      const bounds = body.getBoundingClientRect();
      const gutter = body.clientLeft;
      if (gutter <= 0) throw new Error("This test requires the reserved classic scrollbar gutters.");
      const mirror = { x: bounds.left + gutter / 2, y: bounds.top + 40 };
      const scrollbar = { x: bounds.right - gutter / 2, y: bounds.top + 40 };
      if (document.elementFromPoint(mirror.x, mirror.y) !== body) throw new Error("Mirror gutter probe missed its scroll container.");
      return { mirror, scrollbar };
    });
    await page.mouse.move(gutters.mirror.x, gutters.mirror.y);
    await page.mouse.down();
    await page.mouse.move(gutters.mirror.x - 80, gutters.mirror.y, { steps: 5 });
    assert.ok((await workspaceInteractionState(page)).scrollLeft > 0, "the mirrored gutter admits horizontal panning");
    await page.mouse.up();
    // Press the header's empty top padding to stop inertia without activating content.
    await page.mouse.click(gutters.mirror.x - 80, 2);
    await page.locator(".column-workspace-viewport").evaluate(viewport => { viewport.scrollLeft = 0; });
    await page.mouse.move(gutters.scrollbar.x, gutters.scrollbar.y);
    await page.mouse.down();
    await page.mouse.move(gutters.scrollbar.x - 40, gutters.scrollbar.y, { steps: 5 });
    await page.mouse.move(gutters.scrollbar.x - 40, gutters.scrollbar.y + 100, { steps: 5 });
    await page.mouse.up();
    assert.ok(await page.locator('[data-workspace-column="projects"] .column-workspace__body')
      .evaluate(body => body.scrollTop > 0), "the real scrollbar still scrolls vertically");
    assert.equal((await workspaceInteractionState(page)).scrollLeft, 0, "native scrollbar dragging must not pan the workspace");

  } finally { await browser.close(); }
});
