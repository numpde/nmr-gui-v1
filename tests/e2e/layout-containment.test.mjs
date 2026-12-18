import { openRenderedPage, seedRecentlySeenWelcome } from "./returning-visitor-fixture.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { workspaceBrowsers } from "./workspace-browsers.mjs";
import { chromium, webkit } from "playwright";

const origin = "http://127.0.0.1:8080";
const viewer = `/v1b/jobs/job:layout/analysis-results/analysis_result:sha256:${"a".repeat(64)}#credential=credential:user:key:v1:bafbf632504ce0b3ae04c2bb2e70ec528e1d1e53cdad617bd7465f8834f07310`;

async function assertHelpFits(page) {
  const measured = await page.getByRole("region", { name: "Notifications" }).evaluate(element => ({
    bounds: element.getBoundingClientRect().toJSON(),
    width: document.documentElement.clientWidth,
    height: innerHeight
  }));
  const { bounds, width, height } = measured;
  assert.ok(bounds.width >= Math.min(240, width - 32), "Help must have a readable width independent of its heading");
  assert.ok(bounds.left >= 0 && bounds.top >= 0 && bounds.right <= width + 1 && bounds.bottom <= height + 1,
    `Help escapes the usable viewport: ${JSON.stringify(measured)}`);
}

async function assertTriggerFocused(page, name) {
  await page.waitForFunction(name => document.activeElement?.getAttribute("aria-label") === name, name);
}

for (const browserType of workspaceBrowsers) {
  test(`${browserType.name()}: help opens on click or keyboard activation and returns to its source on dismissal`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 320 } });
      await seedRecentlySeenWelcome(page);
      await openRenderedPage(page, "http://127.0.0.1:5177/v1b");
      await page.evaluate(async () => {
        const fixture = await import("/tests/e2e/fixtures/layout-containment.tsx");
        fixture.showHelp("Help remains available after activation.");
      });
      const trigger = page.getByRole("button", { name: "About Fixture", exact: true });
      const help = page.getByRole("group", { name: "About Fixture", exact: true });
      await trigger.hover();
      await trigger.focus();
      assert.equal(await page.getByRole("region", { name: "Notifications" }).count(), 0,
        "Passing over an information button must not create a notification");

      await trigger.click();
      await help.waitFor({ state: "visible", timeout: 5_000 });
      await assertHelpFits(page);
      await page.getByRole("button", { name: "Outside", exact: true }).click();
      assert.equal(await help.isVisible(), true, "Editing elsewhere must not dismiss requested help");
      await trigger.click();
      assert.equal(await page.getByRole("region", { name: "Notifications" }).getByRole("group").count(), 1,
        "Repeated activation must not stack help panels");

      await page.getByRole("button", { name: "About Second fixture" }).click();
      const second = page.getByRole("group", { name: "About Second fixture" });
      await second.waitFor({ state: "visible" });
      assert.equal(await help.count(), 0, "Another help request replaces the previous explanation");
      await page.keyboard.press("Escape");
      await second.waitFor({ state: "hidden" });
      await assertTriggerFocused(page, "About Second fixture");

      for (const key of ["Enter", "Space"]) {
        await trigger.focus();
        assert.equal(await help.count(), 0, "Returning focus must not reopen help");
        await page.keyboard.press(key);
        await help.waitFor({ state: "visible", timeout: 5_000 });
        await help.getByRole("button", { name: "Dismiss notification: About Fixture" }).click();
        await help.waitFor({ state: "hidden", timeout: 5_000 });
        await assertTriggerFocused(page, "About Fixture");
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

  test(`${browserType.name()}: column help uses the shared host without changing workspace scrolling`, { timeout: 60_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage();
      await seedRecentlySeenWelcome(page);
      await openRenderedPage(page, `${origin}/v1b`);
      const columns = page.locator("[data-workspace-column]");
      await columns.first().waitFor();
      const workspace = page.locator(".column-workspace-viewport");
      for (const viewport of [{ width: 320, height: 320 }, { width: 700, height: 320 }, { width: 1280, height: 720 }]) {
        await page.setViewportSize(viewport);
        const extent = await workspace.evaluate(element => ({
          height: element.clientHeight, scrollHeight: element.scrollHeight,
          width: element.clientWidth, scrollWidth: element.scrollWidth
        }));
        assert.ok(extent.scrollHeight <= extent.height + 1, "Help controls must not create vertical workspace panning");
        assert.ok(extent.scrollWidth > extent.width, "Column panning must remain available");
        for (const column of await columns.all()) {
          const trigger = column.locator(".column-workspace__header .column-information__trigger");
          const title = await trigger.getAttribute("aria-label");
          await trigger.click();
          const help = page.getByRole("group", { name: title, exact: true });
          await help.waitFor({ state: "visible" });
          await assertHelpFits(page);
          assert.equal(await workspace.evaluate(element => element.scrollHeight), extent.scrollHeight,
            "Open help must not enlarge the workspace scrollport");
          await workspace.evaluate(element => { element.scrollLeft = element.scrollWidth; });
          assert.equal(await help.isVisible(), true, "Panning away from the source must leave the explanation available");
          await help.getByRole("button", { name: `Dismiss notification: ${title}`, exact: true }).click();
          await help.waitFor({ state: "hidden" });
        }
      }
    } finally { await browser.close(); }
  });

  test(`${browserType.name()}: long provider help stays readable and scrollable across panning and viewport changes`, { timeout: 60_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 320, height: 260 } });
      await seedRecentlySeenWelcome(page);
      await openRenderedPage(page, "http://127.0.0.1:5177/v1b");
      for (const direction of ["ltr", "rtl"]) {
        await page.evaluate(async direction => {
          document.documentElement.dir = direction;
          const fixture = await import("/tests/e2e/fixtures/layout-containment.tsx");
          fixture.showHelp("See https://api.example.test/help. " +
            "Long explanatory help must remain readable and scrollable. ".repeat(40), true);
        }, direction);
        const trigger = page.getByRole("button", { name: "About Fixture", exact: true });
        await trigger.click();
        const help = page.getByRole("group", { name: "About Fixture", exact: true });
        await help.waitFor({ state: "visible" });
        await assertHelpFits(page);
        assert.equal(await help.evaluate(element => document.activeElement === element), true,
          "Requested help must be reachable immediately by keyboard");
        await page.keyboard.press("End");
        await page.waitForFunction(() => document.querySelector(".workspace-notification-host").scrollTop > 0);
        const website = help.getByRole("link", { name: "Open website" });
        await website.focus();
        assert.equal(await website.getAttribute("href"), "https://api.example.test/help");
        assert.equal(await website.getAttribute("target"), "_blank");
        await page.locator('[aria-label="Help scrollport"]').evaluate(element => {
          element.scrollLeft = 600;
          element.scrollTop = 400;
        });
        assert.equal(await help.isVisible(), true, "Clipping the source must not discard the requested explanation");
        for (const viewport of [{ width: 700, height: 480 }, { width: 320, height: 260 }]) {
          await page.setViewportSize(viewport);
          await assertHelpFits(page);
          const extent = await page.evaluate(() => ({
            width: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth,
            height: document.documentElement.clientHeight, scrollHeight: document.documentElement.scrollHeight
          }));
          assert.equal(extent.scrollWidth, extent.width);
          assert.equal(extent.scrollHeight, extent.height);
        }
        await help.getByRole("button", { name: "Dismiss notification: About Fixture" }).click();
        await help.waitFor({ state: "hidden" });
        await assertTriggerFocused(page, "About Fixture");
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
  test(`${browserType.name()}: tapping information opens persistent help with an explicit dismissal control`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({
        hasTouch: true,
        isMobile: true,
        viewport: { width: 390, height: 844 }
      });
      await seedRecentlySeenWelcome(page);
      await openRenderedPage(page, "http://127.0.0.1:5177/v1b");
      for (const linked of [false, true]) {
        await page.evaluate(async linked => {
          const fixture = await import("/tests/e2e/fixtures/layout-containment.tsx");
          fixture.showHelp("Help remains available after a tap. See https://api.example.test/help.", linked);
        }, linked);
        const trigger = page.getByRole("button", { name: "About Fixture", exact: true });
        const help = page.getByRole("group", { name: "About Fixture", exact: true });
        await trigger.tap();
        await help.waitFor({ state: "visible", timeout: 5_000 });
        await assertHelpFits(page);
        assert.equal(page.context().pages().length, 1, "The information icon must show help before opening a website");
        assert.equal(await help.getByRole("link", { name: "Open website" }).count(), linked ? 1 : 0);
        await page.getByRole("button", { name: "Outside", exact: true }).tap();
        assert.equal(await help.isVisible(), true, "A tap elsewhere must not dismiss requested help");
        await trigger.tap();
        assert.equal(await page.getByRole("region", { name: "Notifications" }).getByRole("group").count(), 1);
        await help.getByRole("button", { name: "Dismiss notification: About Fixture" }).tap();
        await help.waitFor({ state: "hidden", timeout: 5_000 });
        await trigger.tap();
        await help.waitFor({ state: "visible", timeout: 5_000 });
      }
    } finally { await browser.close(); }
  });
}
