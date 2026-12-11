import { seedRecentlySeenWelcome } from "./returning-visitor-fixture.mjs";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import test from "node:test";

import { workspaceBrowsers } from "./workspace-browsers.mjs";

function credentialText(principal) {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  return JSON.stringify({
    schema_id: "nmr.user.private_signing_credential.v2", algorithm: "ed25519",
    principal_ref: principal,
    credential_ref: "credential:user:key:v1:051ba2249e17fc7e9e1c2cd7ee4c4a1a9188352d504f45dac89b2938c28ee875",
    public_key_spki_der_b64: publicKey.export({ format: "der", type: "spki" }).toString("base64"),
    private_key_pkcs8_pem: privateKey.export({ format: "pem", type: "pkcs8" })
  });
}

async function paste(input, text) {
  await input.evaluate((element, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", text);
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: clipboardData });
    element.dispatchEvent(event);
  }, text);
}

async function assertShape(input, shape) {
  assert.equal(await input.getAttribute("data-credential-shape"), shape);
  const colors = await input.evaluate(element => {
    const css = getComputedStyle(element);
    return {
      actual: css.borderTopColor,
      focused: document.activeElement === element,
      outline: css.outlineColor,
      outlineStyle: css.outlineStyle,
      expected: css.getPropertyValue(element.dataset.credentialShape === "invalid"
        ? "--color-message-error" : "--color-message-success").trim()
    };
  });
  const rgb = colors.expected.slice(1).match(/../g).map(value => parseInt(value, 16));
  assert.equal(colors.actual, `rgb(${rgb.join(", ")})`);
  assert.equal(colors.focused, true);
  assert.equal(colors.outlineStyle, "solid");
  assert.equal(colors.outline, colors.actual);
}

for (const browserType of workspaceBrowsers) {
  test(`${browserType.name()}: credential shape controls borders and import while only plausible paste auto-imports`, {
    timeout: 30_000
  }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 320, height: 700 } });
      await seedRecentlySeenWelcome(page);
      page.setDefaultTimeout(5_000);
      await page.goto("http://127.0.0.1:8080/v1b", { waitUntil: "networkidle" });
      const input = page.getByRole("textbox", { name: "Use a credential", exact: true });
      const submit = page.getByRole("button", { name: "Import", exact: true });
      assert.equal(await input.getAttribute("data-credential-shape"), "empty");
      assert.equal(await input.getAttribute("aria-invalid"), null);
      assert.equal(await submit.isDisabled(), true);

      await input.pressSequentially("{");
      await assertShape(input, "invalid");
      assert.equal(await input.getAttribute("aria-invalid"), "true");
      await paste(input, "unfinished");
      assert.equal(await input.inputValue(), "{unfinished");
      assert.equal(await submit.isDisabled(), true);
      assert.equal(await page.getByRole("alert").count(), 0);

      const typed = credentialText("principal:user:typed");
      await input.fill(typed);
      await assertShape(input, "plausible");
      assert.equal(await submit.isEnabled(), true);
      assert.equal(await page.getByRole("button", { name: "Show projects for principal:user:typed", exact: true }).count(), 0);
      await input.fill(typed.slice(0, -1));
      await assertShape(input, "invalid");
      assert.equal(await submit.isDisabled(), true);
      await input.fill(typed);
      await submit.click();
      await page.getByRole("button", { name: "Show projects for principal:user:typed", exact: true }).waitFor();

      await page.getByRole("button", { name: "Add credential", exact: true }).click();
      const pasted = credentialText("principal:user:pasted");
      const halfway = Math.floor(pasted.length / 2);
      await input.fill(pasted.slice(0, halfway));
      await input.evaluate(element => element.setSelectionRange(element.value.length, element.value.length));
      await paste(input, pasted.slice(halfway));
      await page.getByRole("button", { name: "Show projects for principal:user:pasted", exact: true }).waitFor();
    } finally {
      await browser.close();
    }
  });

  test(`${browserType.name()}: credential file action supports keyboard, cancellation and import`, {
    timeout: 30_000
  }, async () => {
    const browser = await browserType.launch();
    try {
      for (const width of [700, 320]) {
        const page = await browser.newPage({ viewport: { width, height: 700 } });
        await seedRecentlySeenWelcome(page);
        page.setDefaultTimeout(5_000);
        await page.goto("http://127.0.0.1:8080/v1b", { waitUntil: "networkidle" });
        const users = page.locator('[data-workspace-column="users"]');
        const action = users.getByRole("button", { name: "Import credential file", exact: true });
        const draft = users.getByRole("textbox", { name: "Use a credential", exact: true });
        await draft.fill("unfinished draft");

        await action.focus();
        const [cancelledChooser] = await Promise.all([
          page.waitForEvent("filechooser"),
          page.keyboard.press("Space")
        ]);
        await cancelledChooser.setFiles([]);
        assert.equal(await draft.inputValue(), "unfinished draft");
        assert.equal(await users.getByRole("alert").count(), 0);

        const [chooser] = await Promise.all([
          page.waitForEvent("filechooser"),
          action.click()
        ]);
        await chooser.setFiles({
          name: "credential.json", mimeType: "application/json",
          buffer: Buffer.from(credentialText("principal:user:file-import"))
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
