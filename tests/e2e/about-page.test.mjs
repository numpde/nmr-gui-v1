import assert from "node:assert/strict";
import test from "node:test";
import { workspaceBrowsers } from "./workspace-browsers.mjs";
import { assertForegroundContrast } from "./foreground-contrast.mjs";

const origin = "http://127.0.0.1:8080";
const sourceCommit = "0123456789abcdef0123456789abcdef01234567";
const resultPath = `/v1b/jobs/job:about/analysis-results/analysis_result:sha256:${"a".repeat(64)}#credential=credential:user:about:initial`;

for (const browserType of workspaceBrowsers) {
  test(`${browserType.name()}: shared tray opens About with immutable build information and preserves the current page`, { timeout: 60_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const context = await browser.newContext();
      await context.route(`${origin}/runtime-config.js`, route => route.fulfill({
        contentType: "application/javascript",
        body: `window.__NMR_GUI_RUNTIME_CONFIG__ = ${JSON.stringify({ nmrApiOrigin: "https://api.example.test:8443", sourceCommit })};`
      }));
      for (const path of ["/v1b", resultPath]) {
        const page = await context.newPage();
        page.setDefaultTimeout(10_000);
        await page.goto(`${origin}${path}`, { waitUntil: "networkidle" });
        const initialUrl = page.url();
        const draft = page.getByRole("textbox", { name: "Credential JSON", exact: true });
        if (path === "/v1b") await draft.fill("Unsaved credential draft");
        const link = page.getByRole("link", { name: "About (opens in a new tab)", exact: true });
        assert.equal(await link.getAttribute("title"), "About");
        assert.equal(await link.innerText(), "");
        const popup = page.waitForEvent("popup");
        await link.click();
        const about = await popup;
        await about.waitForLoadState("networkidle");
        assert.equal(about.url(), `${origin}/about.html`);
        assert.equal(await about.evaluate(() => window.opener), null);
        assert.equal(page.url(), initialUrl);
        if (path === "/v1b") assert.equal(await draft.inputValue(), "Unsaved credential draft");
        await about.getByRole("heading", { name: "About", exact: true }).waitFor();
        const build = about.locator("#build-information");
        assert.equal(await build.locator("code").innerText(), sourceCommit.slice(0, 7));
        assert.equal(await build.locator("code").getAttribute("title"), sourceCommit);
        const time = build.locator("time");
        const builtAt = await time.getAttribute("datetime");
        assert.match(builtAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
        assert.ok(Date.parse(builtAt) <= Date.now());
        assert.equal(await time.innerText(), builtAt.slice(0, 10));
        await about.clock.setSystemTime(new Date("2040-01-01T00:00:00Z"));
        await about.reload({ waitUntil: "networkidle" });
        assert.equal(await time.getAttribute("datetime"), builtAt);
        for (const theme of ["light", "dark"]) {
          await about.evaluate(theme => { localStorage.setItem("theme", theme); }, theme);
          await about.reload({ waitUntil: "networkidle" });
          assert.equal(await about.evaluate(() => getComputedStyle(document.documentElement).colorScheme), theme);
          for (const text of [build, build.locator("code"), time,
            about.getByRole("heading", { name: "About", exact: true }),
            about.getByRole("link", { name: "Open the workspace", exact: true })]) {
            await assertForegroundContrast(text, 4.5);
          }
        }
        await about.close();
        await page.close();
      }
    } finally { await browser.close(); }
  });

  test(`${browserType.name()}: development About does not claim an immutable build or build date`, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage();
      await page.goto("http://127.0.0.1:5177/about.html", { waitUntil: "networkidle" });
      assert.equal(await page.locator("#build-information").innerText(), "Development build");
      assert.equal(await page.locator("#build-information time").count(), 0);
    } finally { await browser.close(); }
  });
}
