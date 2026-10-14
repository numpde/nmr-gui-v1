import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import test from "node:test";
import { workspaceBrowsers } from "./workspace-browsers.mjs";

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
        const request = db.transaction("remembered-v2-credentials").objectStore("remembered-v2-credentials").get("client-signing");
        request.onsuccess = () => resolve(request.result?.credentials?.map(item => item.credentialId) ?? []);
        request.onerror = () => reject(new Error("Credential records could not be read."));
      });
    } finally { db.close(); }
  });
}

for (const browserType of workspaceBrowsers) {
  test(`${browserType.name()}: an accepted v1 response explains the version failure and preserves the pending invitation`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 320, height: 800 } });
      const token = randomBytes(32).toString("base64url");
      let requests = 0;
      await page.route(`${api}/invite/**`, route => {
        requests++;
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
          ...JSON.parse(credential("unsupported")), schema_id: "nmr.user.private_signing_credential.v1"
        }) });
      });
      await page.goto(`${gui}/#invite=${token}`, { waitUntil: "networkidle" });
      const card = page.getByRole("article", { name: "Pending invitation" });
      await card.getByRole("button", { name: "Activate", exact: true }).click();
      const message = card.getByRole("alert");
      await message.waitFor();
      const text = await message.innerText();
      assert.match(text, /The API accepted the invitation/);
      assert.match(text, /This credential document is not v2/);
      assert.match(text, /Ask the sender.*dismiss this invitation card/s);
      assert.equal(text.includes(token), false);
      assert.equal(requests, 1);
      assert.equal(await card.getByRole("button", { name: "Activate", exact: true }).isEnabled(), true);
      await card.getByRole("button", { name: "Dismiss invitation" }).click();
      await page.getByRole("textbox", { name: "Credential JSON", exact: true }).waitFor();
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
      const prior = credential("existing");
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
      await page.getByRole("textbox", { name: "Credential JSON", exact: true }).fill(prior);
      await page.getByRole("button", { name: "Import", exact: true }).click();
      await page.waitForFunction(async () => {
        const request = indexedDB.open("nmr-gui-v1");
        return await new Promise(resolve => {
          request.onsuccess = () => {
            const db = request.result;
            const read = db.transaction("remembered-v2-credentials").objectStore("remembered-v2-credentials").get("client-signing");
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
          const read = db.transaction("remembered-v2-credentials").objectStore("remembered-v2-credentials").get("client-signing");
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
      await card.waitFor();
      await page.reload({ waitUntil: "networkidle" });
      assert.equal(await card.count(), 0);
      await page.goto(`${gui}/#invite=${token}`, { waitUntil: "networkidle" });
      await card.getByRole("button", { name: "Dismiss invitation" }).click();
      await card.waitFor({ state: "detached" });
      assert.equal(await page.getByRole("textbox", { name: "Credential JSON", exact: true }).isVisible(), true);
      assert.equal(requests.length, 0);
    } finally { await browser.close(); }
  });
}
