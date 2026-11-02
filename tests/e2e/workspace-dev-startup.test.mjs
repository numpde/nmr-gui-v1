import assert from "node:assert/strict";
import test from "node:test";
import { workspaceBrowsers } from "./workspace-browsers.mjs";

// A production bundle cannot prove that Vite can resolve its mounted source
// graph. Load each supported workspace through the actual development server.
for (const browserType of workspaceBrowsers) {
for (const path of ["/v1a", "/v1b"]) {
  test(`${browserType.name()}: Vite opens ${path} without broken startup dependencies`, {
    timeout: 60_000
  }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage();
      page.setDefaultTimeout(10_000);
      const failures = [];
      page.on("pageerror", (error) => failures.push(error.message));
      page.on("console", (message) => {
        if (message.type() === "error") failures.push(message.text());
      });
      page.on("requestfailed", (request) => {
        failures.push(`${request.url()}: ${request.failure()?.errorText}`);
      });
      page.on("response", (response) => {
        if (response.status() >= 400) {
          failures.push(`${response.url()}: HTTP ${response.status()}`);
        }
      });
      // Cold Vite transforms took 17 seconds on the single-core test host.
      // Readiness is the imported form, with a bounded source-loading budget.
      const response = await page.goto(`http://127.0.0.1:5177${path}`, {
        waitUntil: "domcontentloaded"
      });
      assert.equal(response?.status(), 200);
      if (path === "/v1a") {
        await page.getByRole("heading", { name: "Workspace v1a is deprecated", exact: true }).waitFor();
        assert.equal(await page.getByRole("link", { name: "Open the current workspace" }).getAttribute("href"), "/");
        assert.deepEqual(failures, []);
        return;
      }
      await page.getByRole("textbox", { name: "Use a credential", exact: true })
        .waitFor({ state: "visible", timeout: 30_000 });
      await page.getByRole("button", {
        name: "Import",
        exact: true
      }).waitFor({ state: "visible", timeout: 30_000 });
      assert.deepEqual(failures, []);
      assert.equal(await page.locator("vite-error-overlay").count(), 0);
      const aboutButton = page.getByRole("button", { name: "About", exact: true });
      await aboutButton.click();
      const about = page.getByRole("link", { name: "About the NMR API (opens in a new tab)", exact: true });
      assert.equal(await about.getAttribute("href"), "https://api.example.test:8443/api/about/");
      for (const width of [1280, 320]) {
        await page.setViewportSize({ width, height: 800 });
        await page.locator(".column-workspace-viewport").evaluate(element => {
          element.style.setProperty("--column-workspace-column-width", "16rem");
        });
        const bounds = await about.boundingBox();
        assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= width, "API About link must be visible before credential import");
        const info = await page.getByLabel("About Credentials", { exact: true }).boundingBox();
        assert.ok(info && (bounds.x >= info.x + info.width || bounds.y >= info.y + info.height), "API About link overlaps the Credentials heading");
        await about.focus();
        await page.keyboard.press("Shift+Tab");
        await page.keyboard.press("Tab");
        assert.ok(await about.evaluate(element => document.activeElement === element && element.matches(":focus-visible")), "API About link is not keyboard reachable");
      }
      assert.deepEqual(failures, []);
    } finally {
      await browser.close();
    }
  });
}
}
