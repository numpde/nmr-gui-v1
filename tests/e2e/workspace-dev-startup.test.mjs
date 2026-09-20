import assert from "node:assert/strict";
import test from "node:test";
import { workspaceBrowsers } from "./workspace-browsers.mjs";

// A production bundle cannot prove that Vite can resolve its mounted source
// graph. Load each supported workspace through the actual development server.
for (const browserType of workspaceBrowsers) {
for (const path of ["/v1a", "/v1b"]) {
  test(`${browserType.name()}: Vite opens ${path} without broken startup dependencies`, {
    timeout: 30_000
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
      const response = await page.goto(`http://127.0.0.1:5177${path}`, {
        waitUntil: "networkidle"
      });
      assert.equal(response?.status(), 200);
      assert.deepEqual(failures, []);
      assert.equal(await page.locator("vite-error-overlay").count(), 0);
      await page.getByRole("textbox", { name: "Credential JSON", exact: true })
        .waitFor({ state: "visible" });
      await page.getByRole("button", {
        name: path === "/v1a" ? "Import typed JSON" : "Import",
        exact: true
      }).waitFor({ state: "visible" });
      assert.deepEqual(failures, []);
    } finally {
      await browser.close();
    }
  });
}
}
