import { openRenderedPage, seedRecentlySeenWelcome } from "./returning-visitor-fixture.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { workspaceBrowsers } from "./workspace-browsers.mjs";
import { chromium, webkit } from "playwright";

const origin = "http://127.0.0.1:8080";
const viewer = `/v1b/jobs/job:layout/analysis-results/analysis_result:sha256:${"a".repeat(64)}#credential=credential:user:key:v1:bafbf632504ce0b3ae04c2bb2e70ec528e1d1e53cdad617bd7465f8834f07310`;

async function assertHelpFits(page, tooltip) {
  const measured = await tooltip.evaluate(element => ({
    bounds: element.getBoundingClientRect().toJSON(),
    width: document.documentElement.clientWidth,
    height: innerHeight
  }));
  const { bounds, width, height } = measured;
  assert.ok(bounds.width >= Math.min(240, width - 16), "Help must have a readable width independent of its heading");
  assert.ok(bounds.left >= 0 && bounds.top >= 0 && bounds.right <= width + 1 && bounds.bottom <= height + 1,
    `Help escapes the usable viewport: ${JSON.stringify(measured)}`);
}

for (const browserType of workspaceBrowsers) {
  test(`${browserType.name()}: help stays open after clicking and reopens with keyboard activation`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 320 } });
      await seedRecentlySeenWelcome(page);
      await openRenderedPage(page, "http://127.0.0.1:5177/v1b");
      await page.evaluate(async () => {
        const fixture = await import("/tests/e2e/fixtures/layout-containment.tsx");
        fixture.showTooltip("top-left", "Help remains available after activation.", false);
      });
      const trigger = page.locator(".column-information__trigger");
      const tooltip = page.locator("#fixture-help");
      const outside = page.getByRole("button", { name: "Outside", exact: true });

      // Use a real click: hover/focus alone miss native popover dismissal
      // between pointer-down and activation.
      await trigger.click();
      await tooltip.waitFor({ state: "visible", timeout: 5_000 });
      await assertHelpFits(page, tooltip);
      await trigger.click();
      assert.equal(await tooltip.isVisible(), true, "Activating visible help must keep it readable");
      await outside.click();
      await tooltip.waitFor({ state: "hidden", timeout: 5_000 });

      await trigger.focus();
      await tooltip.waitFor({ state: "visible", timeout: 5_000 });
      await page.keyboard.press("Escape");
      await tooltip.waitFor({ state: "hidden", timeout: 5_000 });
      for (const key of ["Enter", "Space"]) {
        assert.equal(await trigger.evaluate(element => document.activeElement === element), true);
        await page.keyboard.press(key);
        await tooltip.waitFor({ state: "visible", timeout: 5_000 });
        await page.keyboard.press("Escape");
        await tooltip.waitFor({ state: "hidden", timeout: 5_000 });
      }
    } finally { await browser.close(); }
  });

  test(`${browserType.name()}: visually hidden state labels never enlarge ancestor scrollports`, { timeout: 60_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 320 } });
      await seedRecentlySeenWelcome(page);
      await openRenderedPage(page, "http://127.0.0.1:5177/v1b");
      for (const kind of ["empty", "loading", "unknown"]) {
        await page.evaluate(async kind => {
          const fixture = await import("/tests/e2e/fixtures/layout-containment.tsx");
          fixture.showStateLabels(kind);
        }, kind);
        assert.match(await page.getByRole("status").textContent(), /Collection feedback/);
        for (const position of ["top", "bottom"]) {
          const extent = await page.evaluate(position => {
            const bodies = [...document.querySelectorAll(".column-workspace__body")];
            for (const body of bodies) body.scrollTop = position === "bottom" ? body.scrollHeight : 0;
            const viewport = document.querySelector(".column-workspace-viewport");
            return { height: viewport.clientHeight, scrollHeight: viewport.scrollHeight,
              width: viewport.clientWidth, scrollWidth: viewport.scrollWidth,
              bodyScrolls: bodies.every(body => body.scrollHeight > body.clientHeight) };
          }, position);
          assert.ok(extent.bodyScrolls, "The scenario must contain real column overflow");
          assert.ok(extent.scrollWidth > extent.width, "Horizontal column panning must remain available");
          assert.equal(extent.scrollHeight, extent.height, `${kind} feedback must stay within its scroll owner at ${position}`);
        }
      }
    } finally { await browser.close(); }
  });

  test(`${browserType.name()}: column help stays readable without creating workspace scroll overflow`, { timeout: 60_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage();
      await seedRecentlySeenWelcome(page);
      await openRenderedPage(page, `${origin}/v1b`);
      const columns = page.locator("[data-workspace-column]");
      await columns.first().waitFor();
      for (const viewport of [{ width: 320, height: 320 }, { width: 700, height: 320 }, { width: 1280, height: 720 }]) {
        await page.setViewportSize(viewport);
        const extent = await page.locator(".column-workspace-viewport").evaluate(element => ({
          height: element.clientHeight, scrollHeight: element.scrollHeight,
          width: element.clientWidth, scrollWidth: element.scrollWidth
        }));
        assert.ok(extent.scrollHeight <= extent.height + 1, "Hidden help must not create vertical workspace panning");
        assert.ok(extent.scrollWidth > extent.width, "Column panning must remain available");
        for (const column of await columns.all()) {
          const trigger = column.locator(".column-information__trigger");
          const tooltip = page.locator(`[id="${await trigger.getAttribute("aria-describedby")}"]`);
          await trigger.hover();
          await tooltip.waitFor({ state: "visible" });
          await assertHelpFits(page, tooltip);
          const openExtent = await page.locator(".column-workspace-viewport").evaluate(element => element.scrollHeight);
          assert.equal(openExtent, extent.scrollHeight, "Open help must not enlarge the workspace scrollport");
          await trigger.focus();
          await page.keyboard.press("Escape");
          await tooltip.waitFor({ state: "hidden" });
          await page.mouse.move(0, viewport.height - 1);
          await page.locator("main").focus();
          await trigger.focus();
          await tooltip.waitFor({ state: "visible" });
          await assertHelpFits(page, tooltip);
          await page.keyboard.press("Escape");
          await page.locator("main").focus();
        }
      }
    } finally { await browser.close(); }
  });

  test(`${browserType.name()}: shared help escapes clipping, supports long content, and dismisses across input modes`, { timeout: 60_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 320, height: 260 } });
      await seedRecentlySeenWelcome(page);
      await openRenderedPage(page, "http://127.0.0.1:5177/v1b");
      for (const direction of ["ltr", "rtl"]) {
        await page.evaluate(direction => { document.documentElement.dir = direction; }, direction);
        for (const placement of ["top-left", "bottom-right"]) {
          for (const linked of [false, true]) {
            await page.evaluate(async ({ placement, linked }) => {
              const fixture = await import("/tests/e2e/fixtures/layout-containment.tsx");
              fixture.showTooltip(placement, "See https://api.example.test/help. " + "Long explanatory help must remain readable and scrollable. ".repeat(40), linked);
            }, { placement, linked });
            const trigger = page.locator(".column-information__trigger");
            const tooltip = page.locator("#fixture-help");
            await trigger.focus();
            await tooltip.waitFor({ state: "visible" });
            await assertHelpFits(page, tooltip);
            const bounds = await tooltip.boundingBox();
            assert.ok(bounds.height >= 130,
              `Long help must use available space (${direction}, ${placement}, linked=${linked}): ${JSON.stringify(bounds)}`);
            await page.keyboard.press("Tab");
            assert.equal(await tooltip.evaluate(element => document.activeElement === element), true,
              "Keyboard users must be able to reach scrollable help");
            await page.keyboard.press("End");
            await page.waitForFunction(() => document.querySelector("#fixture-help").scrollTop > 0);
            await page.keyboard.press("Escape");
            await tooltip.waitFor({ state: "hidden" });
            assert.equal(await trigger.evaluate(element => document.activeElement === element), true);
            await page.getByRole("button", { name: "Outside", exact: true }).focus();
            await trigger.hover();
            await tooltip.waitFor({ state: "visible" });
            await tooltip.hover();
            assert.equal(await tooltip.isVisible(), true, "Moving onto help must keep it readable");
            await page.keyboard.press("Escape");
            await tooltip.waitFor({ state: "hidden" });
            if (linked) {
              assert.equal(await trigger.getAttribute("href"), "https://api.example.test/help");
              assert.equal(await trigger.getAttribute("target"), "_blank");
            }
            const extent = await page.evaluate(() => ({
              width: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth,
              height: document.documentElement.clientHeight, scrollHeight: document.documentElement.scrollHeight
            }));
            assert.equal(extent.scrollWidth, extent.width);
            assert.equal(extent.scrollHeight, extent.height);
          }
        }
      }
    } finally { await browser.close(); }
  });

  test(`${browserType.name()}: open help follows its scroll owner and viewport changes`, { timeout: 60_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 320, height: 260 } });
      await seedRecentlySeenWelcome(page);
      await openRenderedPage(page, "http://127.0.0.1:5177/v1b");
      await page.evaluate(async () => {
        const fixture = await import("/tests/e2e/fixtures/layout-containment.tsx");
        fixture.showMovingHelp();
      });
      const trigger = page.locator(".column-information__trigger");
      const tooltip = page.locator("#fixture-help");
      await trigger.focus();
      await tooltip.waitFor({ state: "visible" });
      async function assertReadableOnSide(side) {
        try {
          await page.waitForFunction(side => {
            const trigger = document.querySelector(".column-information__trigger").getBoundingClientRect();
            const help = document.querySelector("#fixture-help").getBoundingClientRect();
            return help.height >= 130 && (side === "above" ? help.bottom <= trigger.top + 1 : help.top >= trigger.bottom - 1);
          }, side, { timeout: 5_000 });
        } catch (error) {
          const measured = await page.evaluate(() => ({
            viewport: [innerWidth, innerHeight],
            trigger: document.querySelector(".column-information__trigger").getBoundingClientRect().toJSON(),
            help: document.querySelector("#fixture-help").getBoundingClientRect().toJSON(),
            placement: {
              top: getComputedStyle(document.querySelector("#fixture-help")).top,
              bottom: getComputedStyle(document.querySelector("#fixture-help")).bottom
            }
          }));
          assert.fail(`Help must remain readable ${side}: ${JSON.stringify(measured)}; ${error.message}`);
        }
        await assertHelpFits(page, tooltip);
      }
      await assertReadableOnSide("above");
      await page.setViewportSize({ width: 320, height: 600 });
      await assertReadableOnSide("below");
      await page.setViewportSize({ width: 320, height: 260 });
      await assertReadableOnSide("above");
      await page.locator('[aria-label="Help scrollport"]').evaluate(element => { element.scrollTop = 150; });
      await assertReadableOnSide("below");
      await page.keyboard.press("Escape");
      await tooltip.waitFor({ state: "hidden" });
    } finally { await browser.close(); }
  });

  test(`${browserType.name()}: focused column help follows panning and layout preferences`, { timeout: 60_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 700, height: 320 } });
      await seedRecentlySeenWelcome(page);
      for (const url of [`${origin}/v1b`, "http://127.0.0.1:5177/v1b"]) {
        await openRenderedPage(page, url);
        const trigger = page.locator(".column-information__trigger").first();
        const tooltip = page.locator(`[id="${await trigger.getAttribute("aria-describedby")}"]`);
        const viewport = page.locator(".column-workspace-viewport");
        async function assertFollows(control) {
          const id = await control.getAttribute("aria-describedby");
          await page.waitForFunction(id => {
            const trigger = document.querySelector(`[aria-describedby="${id}"]`).getBoundingClientRect();
            const help = document.getElementById(id).getBoundingClientRect();
            return Math.abs(help.left - trigger.left) <= 1 && Math.abs(help.top - trigger.bottom) <= 1;
          }, id, { timeout: 5_000 });
          await assertHelpFits(page, page.locator(`[id="${id}"]`));
        }
        await trigger.evaluate(element => {
          element.focus();
          document.querySelector(".column-workspace-viewport").scrollLeft = 30;
        });
        await tooltip.waitFor({ state: "visible" });
        await assertFollows(trigger);
        await viewport.evaluate(element => { element.scrollLeft = 640; });
        await tooltip.waitFor({ state: "hidden", timeout: 5_000 });
        await viewport.evaluate(element => { element.scrollLeft = 0; });
        assert.equal(await tooltip.isVisible(), false);
        await viewport.focus();
        await trigger.focus();
        await tooltip.waitFor({ state: "visible" });
        await page.keyboard.press("Escape");
        await tooltip.waitFor({ state: "hidden" });
        await viewport.focus();
        await viewport.evaluate(element => { element.scrollLeft = 320; });
        const nextTrigger = page.locator(".column-information__trigger").nth(1);
        const nextTooltip = page.locator(`[id="${await nextTrigger.getAttribute("aria-describedby")}"]`);
        await nextTrigger.focus();
        await nextTooltip.waitFor({ state: "visible" });
        await assertFollows(nextTrigger);
        await viewport.evaluate(element => { element.style.setProperty("--column-workspace-column-width", "24rem"); });
        await assertFollows(nextTrigger);
        await page.evaluate(() => { document.documentElement.style.fontSize = "20px"; });
        await assertFollows(nextTrigger);
        await page.keyboard.press("Escape");
        await nextTooltip.waitFor({ state: "hidden" });
      }
    } finally { await browser.close(); }
  });

  test(`${browserType.name()}: help follows both scroll axes and dismisses when its trigger is clipped`, { timeout: 60_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 700, height: 500 } });
      await seedRecentlySeenWelcome(page);
      await openRenderedPage(page, "http://127.0.0.1:5177/v1b");
      for (const direction of ["ltr", "rtl"]) {
        for (const linked of [false, true]) {
          await page.evaluate(async ({ direction, linked }) => {
            const fixture = await import("/tests/e2e/fixtures/layout-containment.tsx");
            fixture.showNestedHelp(direction, linked);
          }, { direction, linked });
          const trigger = page.locator(".column-information__trigger");
          const tooltip = page.locator("#fixture-help");
          const scrollport = page.locator('[aria-label="Help scrollport"]');
          await trigger.focus();
          await tooltip.waitFor({ state: "visible" });
          async function assertTracksTrigger() {
            await page.waitForFunction(direction => {
              const trigger = document.querySelector(".column-information__trigger").getBoundingClientRect();
              const help = document.querySelector("#fixture-help").getBoundingClientRect();
              const left = direction === "rtl" ? trigger.right - help.width : trigger.left;
              const expectedLeft = Math.min(Math.max(8, left), document.documentElement.clientWidth - help.width - 8);
              return Math.abs(help.left - expectedLeft) <= 1 && Math.abs(help.top - trigger.bottom) <= 1;
            }, direction, { timeout: 5_000 });
            await assertHelpFits(page, tooltip);
          }
          await assertTracksTrigger();
          await scrollport.evaluate(element => { element.scrollLeft = 80; });
          await assertTracksTrigger();
          await scrollport.evaluate(element => { element.scrollTop = 60; });
          await assertTracksTrigger();
          for (const axis of ["horizontal", "vertical"]) {
            await scrollport.evaluate((element, axis) => {
              const trigger = document.querySelector(".column-information__trigger").getBoundingClientRect();
              const owner = element.getBoundingClientRect();
              if (axis === "horizontal") element.scrollLeft += trigger.right - owner.left + 40;
              else element.scrollTop += trigger.bottom - owner.top + 20;
            }, axis);
            const control = await trigger.boundingBox();
            assert.ok(control.x > 0 && control.y > 0,
              "The trigger must remain inside the viewport while its ancestor clips it");
            try {
              await tooltip.waitFor({ state: "hidden", timeout: 5_000 });
            } catch (error) {
              const measured = await page.evaluate(() => {
                const control = document.querySelector(".column-information__trigger");
                return { control: control.getBoundingClientRect().toJSON(),
                  owner: document.querySelector('[aria-label="Help scrollport"]').getBoundingClientRect().toJSON() };
              });
              assert.fail(`Clipped help must close (${direction}, linked=${linked}, ${axis}): ${JSON.stringify(measured)}; ${error.message}`);
            }
            await scrollport.evaluate(element => { element.scrollLeft = 0; element.scrollTop = 0; });
            assert.equal(await tooltip.isVisible(), false, "Scrolling back must not reopen dismissed help");
            await trigger.evaluate(element => { element.blur(); element.focus(); });
            await tooltip.waitFor({ state: "visible" });
            await assertTracksTrigger();
          }
          await page.keyboard.press("Tab");
          assert.equal(await tooltip.evaluate(element => document.activeElement === element), true);
          const pan = await scrollport.evaluate(element => {
            const control = document.querySelector(".column-information__trigger").getBoundingClientRect();
            element.scrollLeft += control.right - element.getBoundingClientRect().left + 40;
            return element.scrollLeft;
          });
          await tooltip.waitFor({ state: "hidden", timeout: 5_000 });
          assert.equal(await scrollport.evaluate(element => element.scrollLeft), pan,
            "Dismissing keyboard-focused help must preserve the user's pan");
        }
      }
    } finally { await browser.close(); }
  });

  test(`${browserType.name()}: page layouts fit usable viewport width with scrollable content`, { timeout: 60_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage();
      await seedRecentlySeenWelcome(page);
      for (const [path, view] of [
        ["/v1a", "Workspace v1a is deprecated"], ["/v1b", "Workspace"],
        [viewer, "Result"], ["/about.html", ""]
      ]) {
        await openRenderedPage(page, `${origin}${path}`, { view });
        await page.evaluate(() => {
          document.documentElement.style.scrollbarGutter = "stable";
          const tallContent = document.createElement("div");
          tallContent.style.blockSize = "200vh";
          document.body.append(tallContent);
        });
        for (const width of [280, 305, 320, 360, 700]) {
          await page.setViewportSize({ width, height: 480 });
          const extent = await page.evaluate(() => ({
            width: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth
          }));
          assert.ok(extent.scrollWidth <= extent.width + 1,
            `${path} must fit its usable width at ${width}px: ${JSON.stringify(extent)}`);
        }
      }
    } finally { await browser.close(); }
  });
}

for (const browserType of [chromium, webkit]) {
  test(`${browserType.name()}: touch opens help and tapping outside dismisses it`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({
        hasTouch: true,
        isMobile: true,
        viewport: { width: 390, height: 844 }
      });
      await seedRecentlySeenWelcome(page);
      await openRenderedPage(page, "http://127.0.0.1:5177/v1b");
      await page.evaluate(async () => {
        const fixture = await import("/tests/e2e/fixtures/layout-containment.tsx");
        fixture.showTooltip("top-left", "Help remains available after a tap.", false);
      });
      const trigger = page.locator(".column-information__trigger");
      const tooltip = page.locator("#fixture-help");
      const outside = page.getByRole("button", { name: "Outside", exact: true });

      await trigger.tap();
      await tooltip.waitFor({ state: "visible", timeout: 5_000 });
      await assertHelpFits(page, tooltip);
      await trigger.tap();
      assert.equal(await tooltip.isVisible(), true, "A second tap must not immediately dismiss the help");
      await outside.tap();
      await tooltip.waitFor({ state: "hidden", timeout: 5_000 });
      await trigger.tap();
      await tooltip.waitFor({ state: "visible", timeout: 5_000 });
      await assertHelpFits(page, tooltip);
    } finally { await browser.close(); }
  });
}
