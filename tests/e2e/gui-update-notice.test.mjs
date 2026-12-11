import { openRenderedPage, seedRecentlySeenWelcome, waitForRenderedPage } from "./returning-visitor-fixture.mjs";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import test from "node:test";
import { workspaceBrowsers } from "./workspace-browsers.mjs";

const origin = "http://127.0.0.1:8080";
const loaded = { nmrApiOrigin: "https://api.example.test:8443", sourceCommit: "a".repeat(40) };
const viewerPath = `/v1b/jobs/job:update-proof/analysis-results/analysis_result:sha256:${"a".repeat(64)}#credential=credential:user:key:v1:d870ddd34237c42a6e84f5a5f2ba11476921317f7f43a3e46b2a40b1b1ec363a`;

async function installDeploymentSignal(context, current) {
  await context.route(`${origin}/runtime-config.js`, route => route.fulfill({
    contentType: "application/javascript", body: `window.__NMR_GUI_RUNTIME_CONFIG__ = ${JSON.stringify(loaded)};`
  }));
  await context.route(`${origin}/runtime-config.json`, route => route.fulfill({
    contentType: "application/json", headers: { "Cache-Control": "no-store" }, body: JSON.stringify(current())
  }));
  await context.route(`${loaded.nmrApiOrigin}/**`, route => route.abort());
}

async function rememberViewerUser(context) {
  const page = await context.newPage();
  await seedRecentlySeenWelcome(page);
  await page.route(`${origin}/runtime-config.json`, route => route.fulfill({
    contentType: "application/json", body: JSON.stringify(loaded)
  }));
  await page.goto(`${origin}/v1b`, { waitUntil: "networkidle" });
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  await page.getByRole("textbox", { name: "Use a credential", exact: true }).fill(JSON.stringify({
    schema_id: "nmr.user.private_signing_credential.v2", algorithm: "ed25519",
    principal_ref: "principal:user:update-proof", credential_ref: viewerPath.split("#credential=")[1],
    public_key_spki_der_b64: publicKey.export({ format: "der", type: "spki" }).toString("base64"),
    private_key_pkcs8_pem: privateKey.export({ format: "pem", type: "pkcs8" })
  }));
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.waitForFunction(async () => {
    const db = await new Promise(resolve => {
      const request = indexedDB.open("nmr-gui-v1");
      request.onsuccess = () => resolve(request.result);
    });
    const saved = await new Promise(resolve => {
      const request = db.transaction("remembered-signing-credentials").objectStore("remembered-signing-credentials").get("client-signing");
      request.onsuccess = () => resolve(request.result?.credentials?.length === 1);
    });
    db.close();
    return saved;
  });
  await page.close();
}

// Real production bootstrap and shared toast; only the deployment signal and
// unavailable API are controlled. The loaded document stays on revision A.
for (const browserType of workspaceBrowsers) {
  test(`${browserType.name()}: one update toast survives dismissal, reload, and Results navigation`, { timeout: 60_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const context = await browser.newContext();
      let current = loaded;
      await installDeploymentSignal(context, () => current);
      const page = await context.newPage();
      await seedRecentlySeenWelcome(page);
      page.setDefaultTimeout(10_000);
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.goto(`${origin}/v1b`, { waitUntil: "networkidle" });
      const { privateKey, publicKey } = generateKeyPairSync("ed25519");
      await page.getByRole("textbox", { name: "Use a credential", exact: true }).fill(JSON.stringify({
        schema_id: "nmr.user.private_signing_credential.v2", algorithm: "ed25519",
        principal_ref: "principal:user:update-proof", credential_ref: "credential:user:key:v1:d870ddd34237c42a6e84f5a5f2ba11476921317f7f43a3e46b2a40b1b1ec363a",
        public_key_spki_der_b64: publicKey.export({ format: "der", type: "spki" }).toString("base64"),
        private_key_pkcs8_pem: privateKey.export({ format: "pem", type: "pkcs8" })
      }));
      await page.getByRole("button", { name: "Import", exact: true }).click();
      await page.waitForLoadState("networkidle");
      assert.equal(await page.locator('[data-tone="info"]').count(), 0);
      const initialUrl = page.url();
      const input = page.getByRole("textbox", { name: "Use a credential", exact: true });
      await page.getByRole("button", { name: "Add credential", exact: true }).click();
      await input.fill("Unsaved replacement draft");
      current = { ...loaded, sourceCommit: "b".repeat(40) };
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      const info = page.locator('[data-tone="info"]');
      await info.waitFor();
      assert.match(await info.innerText(), /GUI.*changed.*Reload when convenient/s);
      assert.equal(await page.getByRole("region", { name: "Notifications" }).count(), 1);
      assert.equal(await input.inputValue(), "Unsaved replacement draft");
      assert.equal(page.url(), initialUrl);
      await info.getByRole("button", { name: /Dismiss notification/ }).click();
      current = { ...loaded, sourceCommit: "c".repeat(40) };
      await page.evaluate(() => { window.dispatchEvent(new Event("focus")); window.dispatchEvent(new Event("online")); });
      await page.reload({ waitUntil: "networkidle" });
      await waitForRenderedPage(page);
      assert.equal(await info.count(), 0);
      await openRenderedPage(page, `${origin}${viewerPath}`, { view: "Result" });
      assert.equal(await info.count(), 0);
      assert.deepEqual(errors, []);

      // Other tabs share the allowance; a fresh browser session does not.
      const freshPage = await context.newPage();
      await openRenderedPage(freshPage, `${origin}${viewerPath}`, { view: "Result" });
      assert.equal(await freshPage.locator('[data-tone="info"]').count(), 0);
      const newSession = await browser.newContext();
      await installDeploymentSignal(newSession, () => current);
      await rememberViewerUser(newSession);
      const newPage = await newSession.newPage();
      await openRenderedPage(newPage, `${origin}${viewerPath}`, { view: "Result" });
      await newPage.locator('[data-tone="info"]').waitFor();
    } finally { await browser.close(); }
  });
  test(`${browserType.name()}: simultaneous tabs produce one update toast despite stale document cookies`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const context = await browser.newContext();
      let current = loaded;
      await installDeploymentSignal(context, () => current);
      await rememberViewerUser(context);
      // Firefox can release a Web Lock before another content process receives
      // its cookie update. Keep each document's snapshot local to its own writes.
      await context.addInitScript(() => {
        const native = Object.getOwnPropertyDescriptor(Document.prototype, "cookie");
        let snapshot = native.get.call(document);
        Object.defineProperty(document, "cookie", {
          get: () => snapshot,
          set(value) {
            native.set.call(document, value);
            snapshot = native.get.call(document);
          }
        });
      });
      const pages = await Promise.all([context.newPage(), context.newPage()]);
      await Promise.all(pages.map(page => openRenderedPage(page, `${origin}${viewerPath}`, { view: "Result" })));
      current = { ...loaded, sourceCommit: "b".repeat(40) };
      const checked = Promise.all(pages.map(page => page.waitForResponse(`${origin}/runtime-config.json`)));
      await Promise.all(pages.map(page => page.evaluate(() => window.dispatchEvent(new Event("focus")))));
      await checked;
      await Promise.any(pages.map(page => page.locator('[data-tone="info"]').waitFor()));
      // Wait for each document to finish its render turn after detection.
      await Promise.all(pages.map(page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))));
      const counts = await Promise.all(pages.map(page => page.locator('[data-tone="info"]').count()));
      assert.equal(counts.reduce((sum, count) => sum + count, 0), 1);
    } finally { await browser.close(); }
  });
  test(`${browserType.name()}: deployment JSON is uncached and matches the initial config`, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage();
      await seedRecentlySeenWelcome(page);
      const response = await page.request.get(`${origin}/runtime-config.json`);
      assert.equal(response.status(), 200);
      assert.match(response.headers()["content-type"], /application\/json/);
      assert.equal(response.headers()["cache-control"], "no-store");
      const current = await response.json();
      await page.goto(`${origin}/v1b`, { waitUntil: "networkidle" });
      assert.deepEqual(current, await page.evaluate(() => window.__NMR_GUI_RUNTIME_CONFIG__));
    } finally { await browser.close(); }
  });
}
