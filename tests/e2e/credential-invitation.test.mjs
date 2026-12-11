import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import test from "node:test";
import { workspaceBrowsers } from "./workspace-browsers.mjs";
import { waitForRenderedPage } from "./returning-visitor-fixture.mjs";

const gui = "http://127.0.0.1:8080";
const api = "https://api.example.test:8443";

function credential(user) {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  return JSON.stringify({
    schema_id: "nmr.user.private_signing_credential.v2", algorithm: "ed25519",
    principal_ref: `principal:user:${user}`, credential_ref: `credential:user:key:v1:${createHash("sha256").update(user).digest("hex")}`,
    public_key_spki_der_b64: publicKey.export({ format: "der", type: "spki" }).toString("base64"),
    private_key_pkcs8_pem: privateKey.export({ format: "pem", type: "pkcs8" })
  });
}

async function savedCredentials(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("nmr-gui-v1");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error("Credential store could not be read."));
    });
    try {
      return await new Promise((resolve, reject) => {
        const request = db.transaction("remembered-signing-credentials").objectStore("remembered-signing-credentials").get("client-signing");
        request.onsuccess = () => resolve(request.result?.credentials?.map(item => item.credentialId) ?? []);
        request.onerror = () => reject(new Error("Credential records could not be read."));
      });
    } finally { db.close(); }
  });
}

async function dismissWelcome(page) {
  await page.getByRole("dialog", { name: "Welcome" })
    .getByRole("button", { name: "Continue" }).click();
}

for (const browserType of workspaceBrowsers) {
  test(`${browserType.name()}: saved credentials start with none in use until clicked`, { timeout: 40_000 }, async () => {
    const browser = await browserType.launch();
    try {
      for (const colorScheme of ["light", "dark"]) {
        const page = await browser.newPage({ colorScheme });
        let projectReads = 0;
        await page.route(`${api}/**`, route => {
          if (new URL(route.request().url()).pathname !== "/v1/projects") return route.abort();
          projectReads++;
          return route.fulfill({ status: 200, contentType: "application/json", headers: {
            "Cache-Control": "no-store", "Nmr-Api-Topology": "web",
            "Access-Control-Allow-Origin": "*", "Access-Control-Expose-Headers": "Nmr-Api-Topology"
          }, body: JSON.stringify({ schema_id: "nmr.project.list.response.v1",
            projects: [{ project_ref: "project:startup", description: "Startup Project" }], next_cursor: null }) });
        });
        await page.goto(`${gui}/v1b`, { waitUntil: "networkidle" });
        await dismissWelcome(page);
        await page.getByRole("textbox", { name: "Use a credential", exact: true }).fill(credential("startup"));
        await page.getByRole("button", { name: "Import", exact: true }).click();
        await page.getByRole("button", { name: "Show projects for principal:user:startup", exact: true }).waitFor();
        // Waiting for the next read transaction also waits for the preceding retention write.
        assert.equal((await savedCredentials(page)).length, 1);
        await page.reload({ waitUntil: "networkidle" });
        const activation = page.getByRole("button", { name: "Show projects for principal:user:startup", exact: true });
        await activation.waitFor();
        const card = activation.locator("..");
        assert.equal(await activation.getAttribute("aria-pressed"), "false");
        assert.equal(await card.getAttribute("aria-current"), null);
        assert.equal(await page.evaluate(() => document.activeElement === document.body), true);
        assert.equal(projectReads, 0, "Startup must not send a signed Project read");
        const border = await card.evaluate(node => getComputedStyle(node).borderColor);
        await card.click({ position: { x: 12, y: 12 } });
        await page.getByRole("region", { name: "Projects", exact: true })
          .getByRole("button", { name: "Select Project project:startup", exact: true }).waitFor();
        assert.equal(await activation.getAttribute("aria-pressed"), "true");
        assert.equal(await card.getAttribute("aria-current"), "true");
        assert.equal(projectReads, 1);
        assert.notEqual(await card.evaluate(node => getComputedStyle(node).borderColor), border);
        assert.equal((await savedCredentials(page)).length, 1, "Selection must preserve the saved credential");
        await page.close();
      }
    } finally { await browser.close(); }
  });

  test(`${browserType.name()}: an accepted unsupported response explains the format failure and preserves the pending invitation`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 320, height: 800 } });
      const token = randomBytes(32).toString("base64url");
      let requests = 0;
      await page.route(`${api}/invite/**`, route => {
        requests++;
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
          ...JSON.parse(credential("unsupported")), schema_id: "nmr.user.private_signing_credential.v99"
        }) });
      });
      await page.goto(`${gui}/#invite=${token}`, { waitUntil: "networkidle" });
      await dismissWelcome(page);
      const card = page.getByRole("article", { name: "Pending invitation" });
      await card.getByRole("button", { name: "Activate", exact: true }).click();
      const message = card.getByRole("alert");
      await message.waitFor();
      const text = await message.innerText();
      assert.match(text, /The API accepted the invitation/);
      assert.match(text, /This credential document has an unsupported schema/);
      assert.match(text, /Ask the sender.*dismiss this invitation card/s);
      assert.equal(text.includes(token), false);
      assert.equal(requests, 1);
      assert.equal(await card.getByRole("button", { name: "Activate", exact: true }).isEnabled(), true);
      await card.getByRole("button", { name: "Dismiss invitation" }).click();
      await page.getByRole("textbox", { name: "Use a credential", exact: true }).waitFor();
      assert.equal((await savedCredentials(page)).length, 0);
    } finally { await browser.close(); }
  });

  test(`${browserType.name()}: invitation is ephemeral, unsigned, retryable, and retains existing credentials`, { timeout: 60_000 }, async () => {
    const browser = await browserType.launch();
    const gate = Promise.withResolvers();
    try {
      const page = await browser.newPage();
      page.setDefaultTimeout(10_000);
      const token = randomBytes(32).toString("base64url");
      const document = credential("invited");
      const prior = JSON.stringify({ ...JSON.parse(credential("existing")),
        schema_id: "nmr.user.private_signing_credential.v1", credential_ref: "credential:user:existing:initial" });
      const messages = [];
      page.on("console", message => messages.push(message.text()));
      page.on("pageerror", error => messages.push(error.message));
      await page.addInitScript(secret => {
        window.invitationPersisted = false;
        for (const [prototype, method] of [[Storage.prototype, "setItem"], [IDBObjectStore.prototype, "put"], [IDBObjectStore.prototype, "add"]]) {
          const original = prototype[method];
          prototype[method] = function (...args) {
            if (JSON.stringify(args).includes(secret)) window.invitationPersisted = true;
            return original.apply(this, args);
          };
        }
      }, token);
      const requests = [];
      let accepts = 0;
      await page.route(`${api}/**`, async route => {
        const request = route.request();
        if (new URL(request.url()).pathname.startsWith("/invite/")) {
          requests.push(request);
          accepts++;
          assert.equal(request.url() === `${api}/invite/${token}`, true, "Activation must target the configured API and captured token");
          assert.equal(request.method(), "POST");
          assert.ok(!request.postData());
          for (const name of ["authorization", "signature", "signature-input", "cookie", "referer"]) {
            assert.equal(request.headers()[name], undefined);
          }
          if (accepts === 1) {
            await gate.promise;
            await route.fulfill({ status: 503, body: token + document });
          } else {
            await route.fulfill({ status: 200, contentType: "application/json", body: document });
          }
        } else await route.abort();
      });

      await page.goto(`${gui}/v1b`, { waitUntil: "networkidle" });
      await dismissWelcome(page);
      await page.getByRole("textbox", { name: "Use a credential", exact: true }).fill(prior);
      await page.getByRole("button", { name: "Import", exact: true }).click();
      await page.waitForFunction(async () => {
        const request = indexedDB.open("nmr-gui-v1");
        return await new Promise(resolve => {
          request.onsuccess = () => {
            const db = request.result;
            const read = db.transaction("remembered-signing-credentials").objectStore("remembered-signing-credentials").get("client-signing");
            read.onsuccess = () => { db.close(); resolve(read.result?.credentials?.length === 1); };
          };
        });
      });
      await page.goto(`${gui}/#invite=${token}`, { waitUntil: "networkidle" });
      const card = page.getByRole("article", { name: "Pending invitation" });
      await card.waitFor();
      assert.equal(page.url(), `${gui}/v1b`);
      assert.equal(requests.length, 0);
      assert.equal(await page.evaluate(() => window.invitationPersisted), false);
      await page.setViewportSize({ width: 320, height: 800 });
      await page.locator(".column-workspace-viewport").evaluate(element => element.style.setProperty("--column-workspace-column-width", "16rem"));
      const activate = card.getByRole("button", { name: "Activate", exact: true });
      await activate.focus();
      await page.keyboard.press("Enter");
      await card.getByRole("status").waitFor();
      assert.equal(await activate.isDisabled(), true);
      assert.equal(await card.getByRole("button", { name: "Dismiss invitation" }).isDisabled(), true);
      await page.keyboard.press("Enter");
      assert.equal(requests.length, 1);
      gate.resolve();
      await card.getByRole("alert").waitFor();
      assert.equal((await card.innerText()).includes(token), false);
      assert.match(await card.innerText(), /server error [(]HTTP 503[)].*acceptance is unconfirmed/);
      const bounds = await activate.boundingBox();
      assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 320);
      await activate.click();
      await card.waitFor({ state: "detached" });
      await page.waitForFunction(() => document.body.textContent.includes("principal:user:invited"));
      assert.equal(requests.length, 2);
      await page.waitForFunction(async () => {
        const request = indexedDB.open("nmr-gui-v1");
        return await new Promise(resolve => { request.onsuccess = () => {
          const db = request.result;
          const read = db.transaction("remembered-signing-credentials").objectStore("remembered-signing-credentials").get("client-signing");
          read.onsuccess = () => { db.close(); resolve(read.result?.credentials?.length === 2); };
        }; });
      });
      assert.deepEqual((await savedCredentials(page)).sort(), [JSON.parse(prior).credential_ref, JSON.parse(document).credential_ref].sort());
      assert.equal(await page.evaluate(() => window.invitationPersisted), false);
      assert.equal(messages.some(message => message.includes(token) || message.includes("BEGIN PRIVATE KEY")), false);

      await page.goto(`${gui}/#invite=${token}`, { waitUntil: "networkidle" });
      await card.getByRole("button", { name: "Activate", exact: true }).click();
      await card.waitFor({ state: "detached" });
      assert.equal(requests.length, 3);
      assert.equal((await savedCredentials(page)).length, 2);
      await page.reload({ waitUntil: "networkidle" });
      await waitForRenderedPage(page);
      assert.equal(await card.count(), 0);
      assert.equal((await savedCredentials(page)).length, 2);
    } finally { gate.resolve(); await browser.close(); }
  });

  test(`${browserType.name()}: opening, reloading, and dismissing an invitation never accepts it`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage();
      const requests = [];
      await page.route(`${api}/**`, route => { requests.push(route.request()); return route.abort(); });
      const token = randomBytes(32).toString("base64url");
      const card = page.getByRole("article", { name: "Pending invitation" });
      await page.goto(`${gui}/#invite=${token}`, { waitUntil: "networkidle" });
      await dismissWelcome(page);
      await card.waitFor();
      await page.reload({ waitUntil: "networkidle" });
      await waitForRenderedPage(page);
      assert.equal(await card.count(), 0);
      await page.goto(`${gui}/#invite=${token}`, { waitUntil: "networkidle" });
      await card.getByRole("button", { name: "Dismiss invitation" }).click();
      await card.waitFor({ state: "detached" });
      assert.equal(await page.getByRole("textbox", { name: "Use a credential", exact: true }).isVisible(), true);
      assert.equal(requests.length, 0);
    } finally { await browser.close(); }
  });
}

for (const browserType of workspaceBrowsers) {
  for (const previousVersion of [3, 4, 5]) {
    test(`${browserType.name()}: restores usable v1 credentials from storage v${previousVersion} alongside saved v2`, { timeout: 30_000 }, async () => {
      const browser = await browserType.launch();
      try {
        const page = await browser.newPage();
        const fixtureUrl = `${gui}/credential-migration-fixture`;
        await page.route(fixtureUrl, route => route.fulfill({
          contentType: "text/html", body: "<!doctype html><title>Credential migration fixture</title>"
        }));
        await page.goto(fixtureUrl);
        const legacy = JSON.parse(credential("legacy"));
        legacy.schema_id = "nmr.user.private_signing_credential.v1";
        legacy.credential_ref = "credential:user:legacy:initial";
        const modern = JSON.parse(credential("modern"));
        const before = await page.evaluate(async ({ legacy, modern, previousVersion, api }) => {
          const done = request => new Promise((resolve, reject) => {
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(new Error("Fixture storage operation failed."));
            request.onblocked = () => reject(new Error("Fixture database upgrade is blocked."));
          });
          const request = indexedDB.open("nmr-gui-v1", previousVersion);
          request.onupgradeneeded = () => {
            request.result.createObjectStore("remembered-credentials", { keyPath: "key" });
            if (previousVersion === 5) request.result.createObjectStore("remembered-v2-credentials", { keyPath: "key" });
          };
          const db = await done(request);
          async function stored(document) {
            const pem = document.private_key_pkcs8_pem.replace(/-----[^\n]+-----/g, "").replace(/\s/g, "");
            const key = await crypto.subtle.importKey("pkcs8", Uint8Array.from(atob(pem), c => c.charCodeAt(0)), "Ed25519", false, ["sign"]);
            const publicBytes = Uint8Array.from(atob(document.public_key_spki_der_b64), c => c.charCodeAt(0));
            const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", publicBytes));
            const fingerprint = btoa(String.fromCharCode(...digest)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
            return { apiOrigin: api, credentialId: document.credential_ref, principalRef: document.principal_ref,
              publicKeyFingerprint: fingerprint, signingKey: key };
          }
          const old = await stored(legacy);
          const current = await stored(modern);
          const stores = previousVersion === 5 ? ["remembered-credentials", "remembered-v2-credentials"] : ["remembered-credentials"];
          const transaction = db.transaction(stores, "readwrite");
          const completion = new Promise((resolve, reject) => {
            transaction.oncomplete = resolve;
            transaction.onabort = () => reject(new Error("Fixture transaction failed."));
          });
          transaction.objectStore("remembered-credentials").put(previousVersion === 3
            ? { key: "client-signing", version: 3, revision: 7, remembered: old }
            : { key: "client-signing", version: 4, revision: 7, credentials: [old] });
          if (previousVersion === 5) transaction.objectStore("remembered-v2-credentials").put({
            key: "client-signing", version: 5, revision: 2, credentials: [current] });
          await completion;
          const signature = await crypto.subtle.sign("Ed25519", old.signingKey, new TextEncoder().encode("migration-proof"));
          db.close();
          return Array.from(new Uint8Array(signature));
        }, { legacy, modern, previousVersion, api });
        await page.goto(`${gui}/v1b`, { waitUntil: "networkidle" });
        await dismissWelcome(page);
        const restoredCredential = page.getByRole("button", { name: "Show projects for principal:user:legacy", exact: true });
        await restoredCredential.waitFor();
        const after = await page.evaluate(async () => {
          const db = await new Promise(resolve => { const r = indexedDB.open("nmr-gui-v1"); r.onsuccess = () => resolve(r.result); });
          const envelope = await new Promise(resolve => {
            const r = db.transaction("remembered-signing-credentials").objectStore("remembered-signing-credentials").get("client-signing");
            r.onsuccess = () => resolve(r.result);
          });
          const old = envelope.credentials.find(item => item.credentialId === "credential:user:legacy:initial");
          const signature = await crypto.subtle.sign("Ed25519", old.signingKey, new TextEncoder().encode("migration-proof"));
          db.close();
          return { ids: envelope.credentials.map(item => item.credentialId), signature: Array.from(new Uint8Array(signature)), extractable: old.signingKey.extractable };
        });
        assert.deepEqual(after.signature, before);
        assert.equal(after.extractable, false);
        assert.deepEqual(after.ids.sort(), (previousVersion === 5 ? [legacy.credential_ref, modern.credential_ref] : [legacy.credential_ref]).sort());
        await page.reload({ waitUntil: "networkidle" });
        await restoredCredential.waitFor();
        assert.equal((await savedCredentials(page)).length, previousVersion === 5 ? 2 : 1);
      } finally { await browser.close(); }
    });
  }
}
