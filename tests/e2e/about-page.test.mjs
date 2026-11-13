import { seedRecentlySeenWelcome } from "./returning-visitor-fixture.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { workspaceBrowsers } from "./workspace-browsers.mjs";
import { assertForegroundContrast } from "./foreground-contrast.mjs";

const origin = "http://127.0.0.1:8080";
const sourceCommit = "0123456789abcdef0123456789abcdef01234567";
const aboutHeading = "Explore molecular structures through NMR analysis";
const resultPath = `/v1b/jobs/job:about/analysis-results/analysis_result:sha256:${"a".repeat(64)}#credential=credential:user:key:v1:d9f6cb381f018e5f9c983f592ca24d0bbe511ac7f6419168dcb31b77a7b8263c`;

for (const browserType of workspaceBrowsers) {
  test(`${browserType.name()}: public About content, metadata, and styles work without JavaScript`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      for (const javaScriptEnabled of [true, false]) {
        const page = await browser.newPage({ javaScriptEnabled, viewport: { width: 320, height: 800 } });
        const response = await page.goto(`${origin}/about.html`, { waitUntil: "networkidle" });
        assert.equal(response.status(), 200);
        assert.match(response.headers()["content-type"], /text\/html/);
        assert.ok((await response.text()).includes(aboutHeading), "The scientific introduction must be in the served HTML");
        await page.getByRole("heading", { name: aboutHeading, exact: true }).waitFor();
        await page.getByRole("heading", { name: "Getting started", exact: true }).waitFor();
        assert.match(await page.title(), /NMR workspace.*molecular structure/);
        assert.match(await page.locator('meta[name="description"]').getAttribute("content"), /computational NMR analysis/);
        assert.equal(await page.locator('link[rel="canonical"]').getAttribute("href"), "https://nmr.dapp32.com/about.html");
        assert.equal(await page.getByRole("link", { name: "Open the workspace", exact: true }).getAttribute("href"), "/v1b");
        assert.match(await page.locator("main").innerText(), /signing credential and access to a Project/);
        assert.equal(await page.getByText("More information coming soon.", { exact: true }).count(), 0);
        const stylesheets = await page.locator('link[rel="stylesheet"]').evaluateAll(links => links.map(link => link.href));
        assert.ok(stylesheets.length > 0, "Styles must load from HTML without executing a module");
        for (const url of stylesheets) {
          assert.equal(new URL(url).origin, origin);
          const stylesheet = await page.request.get(url);
          assert.equal(stylesheet.status(), 200);
          assert.match(stylesheet.headers()["content-type"], /text\/css/);
        }
        assert.equal(await page.locator("main").evaluate(element => getComputedStyle(element).display), "grid");
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        await assertForegroundContrast(page.getByRole("heading", { name: aboutHeading, exact: true }), 4.5);
        if (!javaScriptEnabled) assert.equal(await page.locator("#build-information").isVisible(), false);
        await page.close();
      }
    } finally { await browser.close(); }
  });

  test(`${browserType.name()}: About disclosure supports keyboard, dismissal, and narrow screens`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 320, height: 390 } });
      await seedRecentlySeenWelcome(page);
      await page.goto("http://127.0.0.1:5177/v1b", { waitUntil: "networkidle" });
      const trigger = page.getByRole("button", { name: "About", exact: true });
      const links = page.getByRole("navigation", { name: "About links" });
      const app = page.getByRole("link", { name: "About this app (opens in a new tab)", exact: true });
      const api = page.getByRole("link", { name: "About the NMR API (opens in a new tab)", exact: true });
      await trigger.focus();
      await page.keyboard.press("Enter");
      await page.keyboard.press("Tab");
      assert.equal(await app.evaluate(link => document.activeElement === link), true);
      await page.keyboard.press("Tab");
      assert.equal(await api.evaluate(link => document.activeElement === link), true);
      const bounds = await links.boundingBox();
      assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= 320 && bounds.y + bounds.height <= 390,
        "About links must fit inside the narrow viewport");
      await page.keyboard.press("Escape");
      assert.equal(await trigger.getAttribute("aria-expanded"), "false");
      assert.equal(await trigger.evaluate(button => document.activeElement === button), true);
      await page.keyboard.press("Space");
      await page.keyboard.press("Tab");
      await page.keyboard.press("Tab");
      await page.keyboard.press("Tab");
      assert.equal(await trigger.getAttribute("aria-expanded"), "false", "Leaving the links must close the disclosure");
      assert.equal(await page.getByRole("button", { name: /^Theme mode/ }).evaluate(button => document.activeElement === button), true);
      await trigger.click();
      await trigger.click();
      assert.equal(await trigger.getAttribute("aria-expanded"), "false", "Repeated activation toggles the disclosure");
      await trigger.click();
      const draft = page.getByRole("textbox", { name: "Use a credential", exact: true });
      await draft.click();
      assert.equal(await trigger.getAttribute("aria-expanded"), "false");
      assert.equal(await draft.evaluate(input => document.activeElement === input), true,
        "Outside dismissal must preserve the workspace click");
      await trigger.click();
      for (const theme of ["light", "dark"]) {
        await page.evaluate(theme => { localStorage.setItem("theme", theme); window.dispatchEvent(new StorageEvent("storage", { key: "theme", storageArea: localStorage })); }, theme);
        await page.waitForFunction(theme => document.documentElement.classList.contains(`${theme}-mode`), theme);
        await assertForegroundContrast(app, 4.5);
        await assertForegroundContrast(api, 4.5);
      }
    } finally { await browser.close(); }
  });

  test(`${browserType.name()}: shared tray opens About with immutable build information and preserves the current page`, { timeout: 60_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const context = await browser.newContext();
      await context.route(`${origin}/runtime-config.js`, route => route.fulfill({
        contentType: "application/javascript",
        body: `window.__NMR_GUI_RUNTIME_CONFIG__ = ${JSON.stringify({ nmrApiOrigin: "https://api.example.test:8443", sourceCommit })};`
      }));
      await context.route("https://api.example.test:8443/api/about/", route => route.fulfill({
        contentType: "text/html", body: "<h1>About the NMR API</h1>"
      }));
      for (const path of ["/v1b", resultPath]) {
        const page = await context.newPage();
        await seedRecentlySeenWelcome(page);
        page.setDefaultTimeout(10_000);
        await page.goto(`${origin}${path}`, { waitUntil: "networkidle" });
        const initialUrl = page.url();
        const draft = page.getByRole("textbox", { name: "Use a credential", exact: true });
        if (path !== resultPath) await draft.fill("Unsaved credential draft");
        const trigger = page.getByRole("button", { name: "About", exact: true });
        assert.equal(await trigger.count(), 1);
        assert.equal(await page.locator(".preference-control-dock .preference-control").first().getAttribute("aria-label"), "About");
        assert.equal(await trigger.getAttribute("aria-expanded"), "false");
        const link = page.getByRole("link", { name: "About this app (opens in a new tab)", exact: true });
        assert.equal(await link.count(), 0);
        await trigger.click();
        const links = page.getByRole("navigation", { name: "About links" });
        assert.equal(await links.getByRole("link").count(), 2);
        for (const destination of [link, page.getByRole("link", { name: "About the NMR API (opens in a new tab)", exact: true })]) {
          assert.equal(await destination.getAttribute("target"), "_blank");
          assert.equal(await destination.getAttribute("rel"), "noopener noreferrer");
        }
        const apiPopup = page.waitForEvent("popup");
        await page.getByRole("link", { name: "About the NMR API (opens in a new tab)", exact: true }).click();
        const apiAbout = await apiPopup;
        await apiAbout.waitForLoadState("networkidle");
        assert.equal(apiAbout.url(), "https://api.example.test:8443/api/about/");
        assert.equal(await apiAbout.evaluate(() => window.opener), null);
        assert.equal(await trigger.getAttribute("aria-expanded"), "false");
        await apiAbout.close();
        await trigger.click();
        const popup = page.waitForEvent("popup");
        await link.click();
        const about = await popup;
        await about.waitForLoadState("networkidle");
        assert.equal(about.url(), `${origin}/about.html`);
        assert.equal(await about.evaluate(() => window.opener), null);
        assert.equal(page.url(), initialUrl);
        if (path !== resultPath) assert.equal(await draft.inputValue(), "Unsaved credential draft");
        await about.getByRole("heading", { name: aboutHeading, exact: true }).waitFor();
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
            about.getByRole("heading", { name: aboutHeading, exact: true }),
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
