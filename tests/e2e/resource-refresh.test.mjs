import { seedRecentlySeenWelcome } from "./returning-visitor-fixture.mjs";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import test from "node:test";
import { workspaceBrowsers } from "./workspace-browsers.mjs";

for (const browserType of workspaceBrowsers) {
  const layout = "/v1b";
    for (const touch of browserType.name() === "chromium" ? [false, true] : [false]) {
    test(`${browserType.name()} ${layout} ${touch ? "touch" : "mouse"}: refresh gestures survive a pending request and stop polling`, { timeout: 30_000 }, async () => {
      const browser = await browserType.launch();
      try {
        const page = await browser.newPage({ hasTouch: touch, viewport: { width: 1000, height: 700 } });
        await seedRecentlySeenWelcome(page);
        page.setDefaultTimeout(5000);
        let requests = 0;
        let pending = false;
        let reply = "abort";
        const gate = Promise.withResolvers();
        await page.route("https://api.example.test:8443/**", async route => {
          requests++;
          if (pending) await gate.promise;
          if (reply === "abort") await route.abort();
          else await route.fulfill({ status: 200, headers: { "Nmr-Api-Topology": "web", "Cache-Control": "no-store",
            "Access-Control-Allow-Origin": "*", "Access-Control-Expose-Headers": "Nmr-Api-Topology" }, contentType: "application/json",
            body: JSON.stringify({ schema_id: "nmr.project.list.response.v1", next_cursor: null,
              projects: reply === "unchanged" ? [] : [
                { project_ref: "project:one", description: "One" }, { project_ref: "project:two", description: "Two" }
              ] }) });
        });
        await page.goto(`http://127.0.0.1:8080${layout}`, { waitUntil: "networkidle" });
        const { publicKey, privateKey } = generateKeyPairSync("ed25519");
        await page.getByRole("textbox", { name: "Use a credential", exact: true }).fill(JSON.stringify({
          schema_id: "nmr.user.private_signing_credential.v2", algorithm: "ed25519",
          principal_ref: "principal:user:refresh", credential_ref: `credential:user:key:v1:${"1".repeat(64)}`,
          public_key_spki_der_b64: publicKey.export({ type: "spki", format: "der" }).toString("base64"),
          private_key_pkcs8_pem: privateKey.export({ type: "pkcs8", format: "pem" })
        }));
        await page.getByRole("button", { name: "Import", exact: true }).click();
        const refresh = page.getByRole("button", { name: "Refresh projects", exact: true });
        await page.waitForFunction(() => {
          const button = [...document.querySelectorAll("button")].find(el => el.getAttribute("aria-label") === "Refresh projects");
          return button && !button.disabled;
        });
        const initialRequests = requests;
        await page.clock.install();
        pending = true;
        if (touch) { await refresh.tap(); await page.waitForTimeout(80); await refresh.tap(); }
        else await refresh.dblclick({ delay: 80 });
        assert.equal(await refresh.getAttribute("aria-pressed"), "true");
        await page.waitForFunction(() => document.querySelector('[aria-label="Refresh projects"]').getAttribute("aria-busy") === "true");
        assert.equal(requests, initialRequests + 1, "The double activation dispatches only the initial request");
        await page.clock.runFor(10_000);
        assert.equal(requests, initialRequests + 1, "Existing read admission prevents overlapping requests");
        await refresh.click();
        assert.equal(await refresh.getAttribute("aria-pressed"), "false");
        pending = false; gate.resolve();
        await page.waitForFunction(() => document.querySelector('[aria-label="Refresh projects"]').getAttribute("aria-busy") === "false");
        await page.clock.runFor(60_000);
        assert.equal(requests, initialRequests + 1, "Stopping cancels all later polling");
        await refresh.focus();
        await refresh.press("Shift+Enter");
        assert.equal(await refresh.getAttribute("aria-pressed"), "true");
        assert.equal(await refresh.evaluate(button => button === document.activeElement), true);
        await refresh.press("Enter");
        assert.equal(await refresh.getAttribute("aria-pressed"), "false");
        await page.waitForFunction(() => document.querySelector('[aria-label="Refresh projects"]').getAttribute("aria-busy") === "false");
        reply = "unchanged";
        const beforeArrival = requests;
        await refresh.press("Shift+Enter");
        await page.waitForFunction(() => document.querySelector('[aria-label="Refresh projects"]').getAttribute("aria-busy") === "false");
        assert.equal(await refresh.getAttribute("aria-pressed"), "true", "An unchanged successful reply keeps watching");
        await page.clock.runFor(10_000);
        await page.waitForFunction(() => document.querySelector('[aria-label="Refresh projects"]').getAttribute("aria-busy") === "false");
        assert.equal(requests, beforeArrival + 2);
        reply = "changed";
        await page.clock.runFor(10_000);
        await page.waitForFunction(() => document.querySelector('[aria-label="Refresh projects"]').getAttribute("aria-pressed") === "false");
        assert.equal(requests, beforeArrival + 3);
        await page.clock.runFor(60_000);
        assert.equal(requests, beforeArrival + 3, "Accepted changed data cancels every remaining poll");
      } finally { await browser.close(); }
    });
  }
}
