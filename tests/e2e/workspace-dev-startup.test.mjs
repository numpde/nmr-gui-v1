import assert from "node:assert/strict";
import { createHash, generateKeyPairSync } from "node:crypto";
import test from "node:test";
import { workspaceBrowsers } from "./workspace-browsers.mjs";

// A production bundle cannot prove that Vite can resolve its mounted source
// graph. Load each supported workspace through the actual development server.
for (const browserType of workspaceBrowsers) {
  test(`${browserType.name()}: a failed welcome module leaves the workspace usable`, {
    timeout: 60_000
  }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage();
      await page.route("**/src/ui/WelcomeDialog.tsx*", route => route.abort());
      await page.goto("http://127.0.0.1:5177/v1b", { waitUntil: "domcontentloaded" });
      await page.getByText("Welcome message could not be displayed.").waitFor({ timeout: 30_000 });
      await page.getByRole("textbox", { name: "Use a credential", exact: true }).waitFor();
      assert.equal(await page.getByRole("button", { name: "Try again" }).count(), 0);
    } finally {
      await browser.close();
    }
  });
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
      const welcome = page.getByRole("dialog", { name: "Welcome" });
      await welcome.waitFor({ state: "visible", timeout: 30_000 });
      assert.match(await welcome.innerText(), /NMR measurements/);
      assert.equal(await welcome.evaluate(element => element.contains(document.activeElement)), true);
      await welcome.getByRole("button", { name: "Continue" }).click();
      await welcome.waitFor({ state: "hidden" });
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
      const about = page.getByRole("link", { name: "For agents (opens in a new tab)", exact: true });
      assert.equal(await about.getAttribute("href"), "https://api.example.test:8443/.well-known/api-catalog");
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

  test(`${browserType.name()}: welcome respects the one-hour window and keeps invitations`, {
    timeout: 60_000
  }, async () => {
    const browser = await browserType.launch();
    try {
      const context = await browser.newContext({ viewport: { width: 320, height: 700 } });
      const page = await context.newPage();
      const errors = [];
      page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
      page.on("requestfailed", request => errors.push(`${request.url()}: ${request.failure()?.errorText}`));
      await page.route("https://api.example.test:8443/invite/**", route => route.abort());
      await page.goto("http://127.0.0.1:8080/v1b#invite=welcome-test-token");
      const welcome = page.getByRole("dialog", { name: "Welcome" });
      await welcome.waitFor({ state: "visible", timeout: 30_000 });
      assert.equal(await page.evaluate(() => location.hash), "");
      const bounds = await welcome.boundingBox();
      assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 320 && bounds.y >= 0 && bounds.y + bounds.height <= 700);
      const otherTab = await context.newPage();
      await otherTab.goto("http://127.0.0.1:8080/v1b");
      await otherTab.getByRole("textbox", { name: "Use a credential", exact: true }).waitFor();
      assert.equal(await otherTab.getByRole("dialog", { name: "Welcome" }).count(), 0);
      await otherTab.close();
      await welcome.getByRole("button", { name: "Continue" }).click();
      const invitation = page.getByLabel("Pending invitation");
      await invitation.waitFor({ state: "visible" });
      const request = page.waitForRequest("https://api.example.test:8443/invite/welcome-test-token");
      await invitation.getByRole("button", { name: "Activate", exact: true }).click();
      await request;
      await page.reload();
      try {
        await page.getByRole("textbox", { name: "Use a credential", exact: true }).waitFor();
      } catch (error) {
        console.error("Reload state:", await page.locator("body").innerText(), errors.slice(0, 10));
        throw error;
      }
      assert.equal(await welcome.count(), 0);
      // Seed the next document before its welcome decision; the current page
      // may still be loading that feature after the credential form appears.
      await page.addInitScript(() => localStorage.setItem("nmr-gui:welcome-shown-at", String(Date.now() - 3_600_001)));
      await page.reload();
      await welcome.waitFor({ state: "visible", timeout: 30_000 });
      await page.keyboard.press("Escape");
      await welcome.waitFor({ state: "hidden" });
    } finally {
      await browser.close();
    }
  });

  test(`${browserType.name()}: a returning user sees the new welcome once`, {
    timeout: 60_000
  }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage();
      const { privateKey, publicKey } = generateKeyPairSync("ed25519");
      const credential = JSON.stringify({
        schema_id: "nmr.user.private_signing_credential.v2", algorithm: "ed25519",
        principal_ref: "principal:user:welcome-test",
        credential_ref: `credential:user:key:v1:${createHash("sha256").update("welcome-test").digest("hex")}`,
        public_key_spki_der_b64: publicKey.export({ format: "der", type: "spki" }).toString("base64"),
        private_key_pkcs8_pem: privateKey.export({ format: "pem", type: "pkcs8" })
      });
      await page.goto("http://127.0.0.1:8080/v1b");
      const welcome = page.getByRole("dialog", { name: "Welcome" });
      await welcome.getByRole("button", { name: "Continue" }).click();
      await page.getByRole("textbox", { name: "Use a credential", exact: true }).fill(credential);
      await page.getByRole("button", { name: "Import", exact: true }).click();
      await page.getByRole("button", { name: "Show projects for principal:user:welcome-test", exact: true }).waitFor();
      await page.waitForFunction(async () => {
        const db = await new Promise((resolve, reject) => {
          const request = indexedDB.open("nmr-gui-v1");
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        try {
          return await new Promise((resolve, reject) => {
            const request = db.transaction("remembered-signing-credentials").objectStore("remembered-signing-credentials").get("client-signing");
            request.onsuccess = () => resolve((request.result?.credentials?.length ?? 0) > 0);
            request.onerror = () => reject(request.error);
          });
        } finally { db.close(); }
      });
      await page.evaluate(() => {
        localStorage.removeItem("nmr-gui:welcome-shown-at");
        localStorage.removeItem("nmr-gui:welcome-dismissed");
      });
      await page.reload();
      await welcome.waitFor({ state: "visible" });
      await welcome.getByRole("button", { name: "Continue" }).click();
      await page.addInitScript(() => localStorage.setItem("nmr-gui:welcome-shown-at", String(Date.now() - 3_600_001)));
      await page.reload();
      await page.getByRole("button", { name: "Show projects for principal:user:welcome-test", exact: true }).waitFor();
      assert.equal(await welcome.count(), 0);
    } finally {
      await browser.close();
    }
  });
}
