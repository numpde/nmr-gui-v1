import assert from "node:assert/strict";
import test from "node:test";
import { seedRecentlySeenWelcome } from "./returning-visitor-fixture.mjs";
import { workspaceBrowsers } from "./workspace-browsers.mjs";
import { assertSymbolAligned } from "./symbol-alignment.mjs";

for (const browserType of workspaceBrowsers) {
  test(`${browserType.name()}: debug tools require both Shift keys and control the connected map`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage();
      page.setDefaultTimeout(5000);
      await seedRecentlySeenWelcome(page);
      await page.goto("http://127.0.0.1:5177/v1b", { waitUntil: "networkidle", timeout: 15000 });
      await page.getByRole("main", { name: "Workspace", exact: true }).waitFor();
      const debug = page.getByRole("button", { name: "Debug tools" });
      assert.equal(await debug.count(), 0);
      await page.keyboard.down("ShiftLeft");
      assert.equal(await debug.count(), 0);
      await page.keyboard.down("ShiftRight");
      await page.keyboard.up("ShiftRight");
      await page.keyboard.up("ShiftLeft");
      await debug.click();
      const map = page.getByRole("menuitemcheckbox", { name: "Click map" });
      assert.equal(await map.getAttribute("aria-disabled"), "true");
      assert.equal(await page.getByText("node app/scripts/cdp-click-map.mjs").count(), 1);
      await page.evaluate(() => {
        const bridge = { enabled: false, setEnabled(enabled) {
          bridge.enabled = enabled;
          window.dispatchEvent(new Event("nmr-click-map-change"));
        } };
        window.__nmrClickMapBridge = bridge;
        window.dispatchEvent(new Event("nmr-click-map-change"));
      });
      assert.equal(await map.getAttribute("aria-disabled"), null);
      await map.click();
      assert.equal(await page.evaluate(() => window.__nmrClickMapBridge.enabled), true);
      assert.equal(await map.getAttribute("aria-checked"), "true");
      const assertAlignment = () => assertSymbolAligned(map.locator("span").last(), map.locator("svg path"));
      await assertAlignment();
      for (const font of ["Arial, sans-serif", "Georgia, serif"]) {
        for (const size of [16, 24]) {
          await map.evaluate((item, { font, size }) => {
            item.style.fontFamily = font;
            item.style.fontSize = `${size}px`;
          }, { font, size });
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          await assertAlignment();
        }
      }
      await map.click();
      assert.equal(await page.evaluate(() => window.__nmrClickMapBridge.enabled), false);
    } finally { await browser.close(); }
  });
  test(`${browserType.name()}: modifier shortcut also reveals debug tools`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage();
      page.setDefaultTimeout(5000);
      await seedRecentlySeenWelcome(page);
      await page.goto("http://127.0.0.1:5177/v1b", { waitUntil: "networkidle", timeout: 15000 });
      await page.getByRole("main", { name: "Workspace", exact: true }).waitFor();
      const debug = page.getByRole("button", { name: "Debug tools" });
      assert.equal(await debug.count(), 0);
      await page.keyboard.press("Control+Alt+Shift+KeyD");
      await debug.waitFor();
    } finally { await browser.close(); }
  });
}
