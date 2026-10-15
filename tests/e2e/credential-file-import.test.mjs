import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import test from "node:test";

import { workspaceBrowsers } from "./workspace-browsers.mjs";

for (const browserType of workspaceBrowsers) {
  test(`${browserType.name()}: credential file action supports keyboard, cancellation and import`, {
    timeout: 30_000
  }, async () => {
    const browser = await browserType.launch();
    try {
      for (const width of [700, 320]) {
        const page = await browser.newPage({ viewport: { width, height: 700 } });
        page.setDefaultTimeout(5_000);
        await page.goto("http://127.0.0.1:8080/v1b", { waitUntil: "networkidle" });
        const users = page.locator('[data-workspace-column="users"]');
        const action = users.getByRole("button", { name: "Import credential file", exact: true });
        const draft = users.getByRole("textbox", { name: "Use a credential", exact: true });
        await draft.fill("unfinished draft");

        await action.focus();
        const cancelledChooser = page.waitForEvent("filechooser");
        await page.keyboard.press("Space");
        await (await cancelledChooser).setFiles([]);
        assert.equal(await draft.inputValue(), "unfinished draft");
        assert.equal(await users.getByRole("alert").count(), 0);

        const { privateKey, publicKey } = generateKeyPairSync("ed25519");
        const credential = {
          schema_id: "nmr.user.private_signing_credential.v2", algorithm: "ed25519",
          principal_ref: "principal:user:file-import",
          credential_ref: "credential:user:key:v1:051ba2249e17fc7e9e1c2cd7ee4c4a1a9188352d504f45dac89b2938c28ee875",
          public_key_spki_der_b64: publicKey.export({ format: "der", type: "spki" }).toString("base64"),
          private_key_pkcs8_pem: privateKey.export({ format: "pem", type: "pkcs8" })
        };
        const chooser = page.waitForEvent("filechooser");
        await action.click();
        await (await chooser).setFiles({
          name: "credential.json", mimeType: "application/json",
          buffer: Buffer.from(JSON.stringify(credential))
        });
        await page.getByRole("button", { name: "Show projects for principal:user:file-import", exact: true })
          .waitFor({ state: "visible" });
        await action.waitFor({ state: "hidden" });
        await page.close();
      }
    } finally {
      await browser.close();
    }
  });
}
