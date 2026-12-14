import assert from "node:assert/strict";
import test from "node:test";
import { workspaceBrowsers } from "./workspace-browsers.mjs";

for (const browserType of workspaceBrowsers) {
  test(`${browserType.name()}: accessible label reflection survives inspection in both worlds`, { timeout: 20_000 }, async t => {
    const browser = await browserType.launch();
    t.after(() => browser.close());
    console.log(`${browserType.name()} ${browser.version()}`);
    for (const mode of ["main-first", "role-first", "main-only", "role-only", "no-attribute", "script-reference"]) {
      await t.test(mode, { timeout: 5_000 }, async c => {
        const context = await browser.newContext();
        c.after(() => context.close());
        const page = await context.newPage();
        await page.setContent('<span id="label">Save</span><button id="button" aria-labelledby="label"></button>');
        if (mode === "no-attribute") {
          await page.evaluate(() => {
            const button = document.querySelector("button");
            button.removeAttribute("aria-labelledby");
            button.textContent = "Save";
          });
        }
        if (mode === "script-reference") {
          await page.evaluate(() => {
            const button = document.querySelector("button");
            button.removeAttribute("aria-labelledby");
            button.ariaLabelledByElements = [document.querySelector("#label")];
          });
        }
        const mainRead = () => page.evaluate(() => { void document.querySelector("button").ariaLabelledByElements; });
        const roleRead = () => page.getByRole("button", { name: "Save", exact: true }).click({ trial: true });
        if (["main-first", "main-only", "no-attribute", "script-reference"].includes(mode)) await mainRead();
        if (mode !== "main-only") await roleRead();
        if (["role-first", "main-only"].includes(mode)) await mainRead();
        if (mode === "role-only") await roleRead();
        assert.equal(await page.evaluate(() => document.querySelector("#label").textContent), "Save");
      });
    }
  });
}
