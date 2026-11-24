import { seedRecentlySeenWelcome } from "./returning-visitor-fixture.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { workspaceBrowsers } from "./workspace-browsers.mjs";
import { assertForegroundContrast } from "./foreground-contrast.mjs";

const origin = "http://127.0.0.1:8080";
const sourceCommit = "0123456789abcdef0123456789abcdef01234567";
const aboutHeading = "Molecular debugger";
const resultPath = `/v1b/jobs/job:about/analysis-results/analysis_result:sha256:${"a".repeat(64)}#credential=credential:user:key:v1:d9f6cb381f018e5f9c983f592ca24d0bbe511ac7f6419168dcb31b77a7b8263c`;

async function assertReadableNavigation(page, nav, width) {
  await page.setViewportSize({ width, height: 800 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  for (const link of await nav.getByRole("link").all()) {
    const box = await link.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= width, "Navigation links must fit the viewport");
    await assertForegroundContrast(link, 4.5);
  }
}

for (const browserType of workspaceBrowsers) {
  test(`${browserType.name()}: public navigation works before JavaScript in development and production`, { timeout: 60_000 }, async () => {
    const browser = await browserType.launch();
    try {
      for (const serverOrigin of [origin, "http://127.0.0.1:5177"]) {
        for (const path of ["/about", "/about.html", "/providers", "/providers.html", "/", "/v1b"]) {
          const page = await browser.newPage({ javaScriptEnabled: false });
          const response = await page.goto(`${serverOrigin}${path}`, { waitUntil: "networkidle" });
          assert.equal(response.status(), 200);
          const isAbout = path.startsWith("/about");
          const isProviders = path.startsWith("/providers");
          const expectedLinks = isAbout ? ["/v1b", "/providers"]
            : isProviders ? ["/v1b", "/about"] : ["/about", "/providers"];
          if (isAbout) await page.getByRole("heading", { name: aboutHeading, exact: true }).waitFor();
          if (isProviders) await page.getByRole("heading", { name: "Analysis providers", exact: true }).waitFor();
          if (isAbout) {
            assert.equal(await page.locator('link[rel="canonical"]').getAttribute("href"), "https://nmr.dapp32.com/about");
          }
          assert.equal(await page.locator("html").evaluate(element => getComputedStyle(element).colorScheme), "light",
            "Without JavaScript, the site uses its readable light fallback");
          const nav = page.getByRole("navigation", { name: "Related pages", exact: true });
          assert.deepEqual(await nav.locator("a").evaluateAll(links => links.map(link => link.getAttribute("href"))), expectedLinks);
          const fileLinks = await page.locator("a[href]").evaluateAll(links => links.map(link => new URL(link.href))
            .filter(url => url.origin === location.origin && url.pathname.endsWith(".html")).map(url => url.pathname));
          assert.deepEqual(fileLinks, [], "Public navigation must use extensionless URLs, including when entered through an HTML alias");
          assert.equal(await nav.evaluate(element => getComputedStyle(element).display), "flex");
          for (const width of [320, 1200]) await assertReadableNavigation(page, nav, width);
          await page.keyboard.press("Tab");
          assert.equal(await nav.locator("a").first().evaluate(link => link === document.activeElement), true);
          const focusStyle = await nav.locator("a").first().evaluate(link => {
            const style = getComputedStyle(link);
            return { visible: link.matches(":focus-visible"), outline: style.outlineStyle, width: parseFloat(style.outlineWidth) };
          });
          assert.ok(focusStyle.visible && focusStyle.outline !== "none" && focusStyle.width > 0);
          await page.keyboard.press("Tab");
          assert.equal(await nav.locator("a").nth(1).evaluate(link => link === document.activeElement), true);
          for (const [index, href] of expectedLinks.entries()) {
            await page.goto(`${serverOrigin}${path}`, { waitUntil: "networkidle" });
            const link = nav.locator("a").nth(index);
            await link.focus();
            if (isProviders && href === "/v1b") {
              assert.equal(await link.getAttribute("aria-label"), "Open the workspace (opens in a new tab)");
              const popup = page.waitForEvent("popup");
              await page.keyboard.press("Enter");
              const opened = await popup;
              await opened.waitForLoadState();
              assert.equal(new URL(opened.url()).pathname, href);
              assert.equal(await link.getAttribute("rel"), "noopener noreferrer");
              await opened.close();
            } else {
              assert.equal(await link.getAttribute("target"), null);
              await page.keyboard.press("Enter");
              await page.waitForURL(`${serverOrigin}${href}`);
              if (href === "/v1b") await page.getByRole("status").filter({ hasText: "Loading" }).waitFor();
              else await page.getByRole("heading", { name: href === "/about" ? aboutHeading : "Analysis providers", exact: true }).waitFor();
              assert.equal(page.context().pages().length, 1, "Public-page navigation must stay in the current tab");
            }
          }
          await page.close();
        }
      }
    } finally { await browser.close(); }
  });

  test(`${browserType.name()}: public navigation is readable in the applied light and dark themes`, { timeout: 60_000 }, async () => {
    const browser = await browserType.launch();
    try {
      for (const serverOrigin of [origin, "http://127.0.0.1:5177"]) {
        for (const path of ["/about.html", "/providers", "/v1b"]) {
          const page = await browser.newPage({ colorScheme: "light" });
          const bootstrap = Promise.withResolvers();
          try {
            // Hold the workspace after theme initialization so its real loading navigation remains visible.
            if (path === "/v1b") {
              await page.route(/\/column-bootstrap[.-][^/]*$/, async route => {
                await bootstrap.promise;
                await route.continue();
              });
            }
            await page.goto(`${serverOrigin}${path}`, { waitUntil: "domcontentloaded" });
            const nav = page.getByRole("navigation", { name: "Related pages", exact: true });
            for (const theme of ["light", "dark"]) {
              await page.emulateMedia({ colorScheme: theme });
              await page.waitForFunction(theme => getComputedStyle(document.documentElement).colorScheme === theme, theme);
              for (const width of [320, 1200]) {
                await assertReadableNavigation(page, nav, width);
                for (const link of await nav.getByRole("link").all()) {
                  await link.focus();
                  assert.equal(await link.evaluate(element => element.matches(":focus-visible")), true);
                }
              }
            }
          } finally {
            bootstrap.resolve();
            await page.close();
          }
        }
      }
    } finally { await browser.close(); }
  });

  test(`${browserType.name()}: singular provider.html is an unknown route, not a catalog alias`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      for (const serverOrigin of [origin, "http://127.0.0.1:5177"]) {
        const page = await browser.newPage();
        await page.goto(`${serverOrigin}/provider.html`, { waitUntil: "networkidle" });
        await page.getByRole("heading", { name: "Page not found", exact: true }).waitFor();
        assert.equal(await page.title(), "Page not found");
        assert.equal(await page.getByRole("heading", { name: "Analysis providers", exact: true }).count(), 0);
        assert.equal(await page.locator('link[rel="canonical"]').count(), 0);
        assert.equal(new URL(page.url()).pathname, "/provider.html");
        assert.equal(await page.getByRole("link", { name: "Open the workspace", exact: true }).getAttribute("href"), "/");
        await page.close();
      }
    } finally { await browser.close(); }
  });

  test(`${browserType.name()}: Providers resolves as an HTML document in development and production`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({ javaScriptEnabled: false });
      for (const serverOrigin of [origin, "http://127.0.0.1:5177"]) {
        for (const path of ["/providers", "/providers?source=workspace", "/providers.html"]) {
          const response = await page.goto(`${serverOrigin}${path}`, { waitUntil: "networkidle" });
          assert.equal(response.status(), 200);
          assert.match(response.headers()["content-type"], /text\/html/);
          assert.match(await page.title(), /Molecular debugger/);
          assert.match(await page.title(), /Providers/i);
          const updatedAt = await page.locator("time").getAttribute("datetime");
          assert.match(updatedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
          assert.equal(await page.locator("time").innerText(), updatedAt.replace("T", " ").replace("Z", " UTC"));
          await page.getByRole("heading", { level: 1 }).waitFor();
          assert.deepEqual((await page.locator(".provider-list h3").allTextContents()).sort(),
            ["Magnet", "NMRPeak", "NMRNet++", "SECS", "ChefNMR2", "NMRTrans", "PRISM", "MolDeTr"].sort());
          assert.equal(await page.locator(".provider-analysis-kinds").count(), 8);
          const descriptions = await page.locator(".provider-list section > p:not([class])").allTextContents();
          assert.equal(descriptions.length, 8);
          assert.ok(descriptions.every(text => text.length > 50), "Full descriptions must be readable without JavaScript");
          assert.ok(descriptions.some(text => /J-coupling partners are not identified/.test(text)));
          assert.equal(await page.getByRole("link", { name: "Integration", exact: true }).getAttribute("href"),
            "https://github.com/numpde/magnet-deploy");
          const sourceLinks = await page.locator(".provider-links a").evaluateAll(links =>
            links.map(link => ({ text: link.textContent, href: link.getAttribute("href") })));
          assert.ok(sourceLinks.length >= 8);
          assert.ok(sourceLinks.every(link => link.text && /^https?:\/\//.test(link.href)));
          assert.equal(await page.locator(".provider-publications").count(), 7);
          assert.match(await page.locator(".provider-publications").first().innerText(), /Fanjie Xu et al\. \(2026\).*arXiv/);
          assert.equal(await page.getByRole("link", { name: "arXiv", exact: true }).getAttribute("href"),
            "https://arxiv.org/abs/2602.08752");
          assert.equal(await page.getByRole("link", { name: "bioRxiv preprint", exact: true }).getAttribute("href"),
            "https://doi.org/10.64898/2026.10.29.762711");
          assert.equal(await page.getByText("Enable JavaScript to display the provider catalog.", { exact: true }).count(), 0);
          assert.equal(await page.locator('link[rel="canonical"]').getAttribute("href"),
            "https://nmr.dapp32.com/providers");
          const head = await page.request.head(`${serverOrigin}${path}`);
          assert.equal(head.status(), 200);
          assert.match(head.headers()["content-type"], /text\/html/);
        }
      }
    } finally { await browser.close(); }
  });

  test(`${browserType.name()}: Providers tray link opens the catalog without leaving the workspace`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 320, height: 800 } });
      await seedRecentlySeenWelcome(page);
      await page.goto(`${origin}/v1b`, { waitUntil: "networkidle" });
      const link = page.getByRole("link", { name: "Providers (opens in a new tab)", exact: true });
      await link.focus();
      const opened = page.waitForEvent("popup");
      await page.keyboard.press("Enter");
      const catalog = await opened;
      await catalog.getByRole("heading", { level: 1 }).waitFor();
      await catalog.getByRole("heading", { name: "ChefNMR2", exact: true }).waitFor();
      await catalog.waitForFunction(() => document.querySelector(".provider-updated-relative")?.textContent.includes("ago"));
      assert.match(await catalog.locator(".provider-updated time").innerText(), /UTC$/);
      const geometry = await catalog.evaluate(() => {
        const relative = document.querySelector(".provider-updated-relative");
        const text = relative.textContent;
        const bounds = () => document.querySelector(".provider-updated").getBoundingClientRect().toJSON();
        relative.textContent = "";
        const empty = bounds();
        relative.textContent = text;
        return { empty, filled: bounds() };
      });
      assert.deepEqual(geometry.filled, geometry.empty, "Adding the relative label must not move the timestamp row");
      assert.equal(new URL(page.url()).pathname, "/v1b");
      assert.equal(new URL(catalog.url()).pathname, "/providers");
      assert.equal(await catalog.evaluate(() => window.opener === null), true);
      assert.equal(await catalog.getByRole("region", { name: "Integrated", exact: true }).getByRole("heading", { level: 3 }).count(), 5);
      assert.equal(await catalog.getByRole("region", { name: "Candidates for integration", exact: true }).getByRole("heading", { level: 3 }).count(), 3);
      await catalog.getByRole("heading", { name: "Magnet", exact: true }).waitFor();
      await catalog.getByRole("heading", { name: "NMRPeak", exact: true }).waitFor();
      await catalog.getByRole("heading", { name: "NMRNet++", exact: true }).waitFor();
      await catalog.getByRole("heading", { name: "SECS", exact: true }).waitFor();
      assert.match(await catalog.locator("main").innerText(), /Chemical-shift prediction from molecular structure/);
      assert.equal(await catalog.getByRole("link", { name: "Integration", exact: true }).getAttribute("href"),
        "https://github.com/numpde/magnet-deploy");
      for (const theme of ["light", "dark"]) {
        await catalog.emulateMedia({ colorScheme: theme });
        for (const width of [320, 1200]) {
          await catalog.setViewportSize({ width, height: 800 });
          assert.equal(await catalog.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
          if (width === 1200) {
            const exact = await catalog.locator(".provider-updated time").boundingBox();
            const relative = await catalog.locator(".provider-updated-relative").boundingBox();
            assert.ok(relative.x >= exact.x + exact.width && Math.abs(relative.y - exact.y) < 8,
              "Exact and relative update times must share one line when space permits");
          }
          await assertForegroundContrast(catalog.getByRole("heading", { level: 1 }), 4.5);
        }
      }
    } finally { await browser.close(); }
  });

  test(`${browserType.name()}: public About content, metadata, and styles work without JavaScript`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      for (const javaScriptEnabled of [true, false]) {
        const page = await browser.newPage({ javaScriptEnabled, viewport: { width: 320, height: 800 } });
        const response = await page.goto(`${origin}/about`, { waitUntil: "networkidle" });
        assert.equal(response.status(), 200);
        assert.match(response.headers()["content-type"], /text\/html/);
        assert.ok((await response.text()).includes(aboutHeading), "The scientific introduction must be in the served HTML");
        await page.getByRole("heading", { name: aboutHeading, exact: true }).waitFor();
        await page.getByRole("heading", { name: "Getting started", exact: true }).waitFor();
        assert.match(await page.title(), /Molecular debugger.*NMR analysis/);
        assert.match(await page.locator('meta[name="description"]').getAttribute("content"), /computational NMR analysis/);
        assert.equal(await page.locator('link[rel="canonical"]').getAttribute("href"), "https://nmr.dapp32.com/about");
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

  test(`${browserType.name()}: About dialog supports keyboard, dismissal, and narrow screens`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 320, height: 390 } });
      await seedRecentlySeenWelcome(page);
      await page.goto(`${origin}/v1b`, { waitUntil: "networkidle" });
      const trigger = page.getByRole("button", { name: "About", exact: true });
      const dialog = page.getByRole("dialog", { name: "Welcome" });
      const app = page.getByRole("link", { name: "For humans (opens in a new tab)", exact: true });
      const api = page.getByRole("link", { name: "For agents (opens in a new tab)", exact: true });
      await trigger.focus();
      await page.keyboard.press("Enter");
      await dialog.waitFor();
      assert.equal(await dialog.evaluate(element => element.contains(document.activeElement)), true);
      const bounds = await dialog.boundingBox();
      assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= 320 && bounds.y + bounds.height <= 390,
        "About dialog must fit inside the narrow viewport");
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      assert.equal(await trigger.evaluate(button => document.activeElement === button), true);
      await page.keyboard.press("Space");
      await dialog.waitFor();
      for (const theme of ["light", "dark"]) {
        await page.evaluate(theme => { localStorage.setItem("theme", theme); window.dispatchEvent(new StorageEvent("storage", { key: "theme", storageArea: localStorage })); }, theme);
        await page.waitForFunction(theme => document.documentElement.classList.contains(`${theme}-mode`), theme);
        await assertForegroundContrast(app, 4.5);
        await assertForegroundContrast(api, 4.5);
      }
      await dialog.getByRole("button", { name: "Continue" }).click();
      assert.equal(await page.evaluate(() => localStorage.getItem("nmr-gui:welcome-manually-opened")), "yes");
      await page.evaluate(() => localStorage.removeItem("nmr-gui:welcome-shown-at"));
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.getByRole("textbox", { name: "Use a credential", exact: true }).waitFor();
      assert.equal(await dialog.count(), 0, "Manually opening About must suppress automatic welcome even without credentials");
    } finally { await browser.close(); }
  });

  test(`${browserType.name()}: welcome keeps reading and dismissal accessible without moving the workspace`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage();
      await seedRecentlySeenWelcome(page);
      await page.goto(`${origin}/v1b`, { waitUntil: "networkidle" });
      const trigger = page.getByRole("button", { name: "About", exact: true });
      const dialog = page.getByRole("dialog", { name: "Welcome" });
      for (const [width, height, fontSize] of [[720, 841, 16], [320, 390, 16], [320, 390, 32]]) {
        await page.setViewportSize({ width, height });
        await page.evaluate(size => { document.documentElement.style.fontSize = `${size}px`; }, fontSize);
        const before = await page.locator(".column-workspace-viewport").evaluate(e => ({ x:e.scrollLeft, y:e.scrollTop }));
        await trigger.focus();
        await trigger.press("Enter");
        await dialog.waitFor();
        await page.waitForFunction(() => document.activeElement === document.querySelector(".welcome-dialog__title"));
        const body = dialog.locator(".welcome-dialog__body");
        assert.equal(await body.evaluate(e => e.scrollTop), 0, "opening preserves the start of the introduction");
        assert.equal(await body.evaluate(e => e.scrollWidth <= e.clientWidth + 1), true, "text reflows without horizontal scrolling");
        const close = dialog.getByRole("button", { name: "Continue" });
        const bounds = await close.boundingBox();
        assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= width && bounds.y + bounds.height <= height,
          "Continue stays reachable at narrow widths and enlarged text");
        const links = dialog.getByRole("link");
        const expectedLinks = await links.evaluateAll(elements => elements.map(e => e.href));
        // Native scroll containers may add a focus stop; every control must remain reachable.
        for (const direction of ["Tab", "Shift+Tab"]) {
          const seen = new Set();
          for (let step = 0; step < expectedLinks.length + 3; step += 1) {
            await page.keyboard.press(direction);
            await page.waitForFunction(() => document.querySelector('[role="dialog"]').contains(document.activeElement));
            const active = await page.evaluate(() => {
              const element = document.activeElement;
              const style = getComputedStyle(element);
              return { name: element.href ?? element.textContent, interactive: element.matches("a,button"),
                outlined: style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) > 0 };
            });
            if (active.interactive) assert.ok(active.outlined, `${direction} must visibly focus ${active.name}`);
            seen.add(active.name);
          }
          for (const href of expectedLinks) assert.ok(seen.has(href), `${direction} must reach ${href}`);
          assert.ok(seen.has("Continue"), `${direction} must reach dismissal`);
        }
        await links.last().focus();
        await page.keyboard.press("End");
        await page.waitForFunction(() => {
          const e = document.querySelector(".welcome-dialog__body");
          return e.scrollTop + e.clientHeight >= e.scrollHeight - 1;
        });
        await close.focus();
        await close.press("Enter");
        await dialog.waitFor({ state: "hidden" });
        assert.equal(await trigger.evaluate(e => e === document.activeElement), true);
        assert.deepEqual(await page.locator(".column-workspace-viewport").evaluate(e => ({ x:e.scrollLeft, y:e.scrollTop })), before,
          "the welcome must not move the underlying workspace");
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
      await context.route("https://api.example.test:8443/.well-known/api-catalog", route => route.fulfill({
        contentType: "application/json", body: JSON.stringify({ linkset: [] })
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
        await trigger.waitFor({ state: "visible" });
        assert.equal(await trigger.count(), 1);
        assert.equal(await page.locator(".preference-control-dock .preference-control").first().getAttribute("aria-label"), "About");
        const link = page.getByRole("link", { name: "For humans (opens in a new tab)", exact: true });
        assert.equal(await link.count(), 0);
        await trigger.click();
        const dialog = page.getByRole("dialog", { name: "Welcome" });
        await dialog.waitFor();
        for (const destination of await dialog.locator('a:not([href^="mailto:"])').all()) {
          assert.equal(await destination.getAttribute("target"), "_blank");
          assert.equal(await destination.getAttribute("rel"), "noopener noreferrer");
        }
        const apiPopup = page.waitForEvent("popup");
        await page.getByRole("link", { name: "For agents (opens in a new tab)", exact: true }).click();
        const apiAbout = await apiPopup;
        await apiAbout.waitForLoadState("networkidle");
        assert.equal(apiAbout.url(), "https://api.example.test:8443/.well-known/api-catalog");
        assert.equal(await apiAbout.evaluate(() => window.opener), null);
        await apiAbout.close();
        const popup = page.waitForEvent("popup");
        await link.click();
        const about = await popup;
        await about.waitForLoadState("networkidle");
        assert.equal(about.url(), `${origin}/about`);
        assert.equal(await about.evaluate(() => window.opener), null);
        await dialog.getByRole("button", { name: "Continue" }).click();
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
      await page.goto("http://127.0.0.1:5177/about", { waitUntil: "networkidle" });
      assert.equal(await page.locator("#build-information").innerText(), "Development build");
      assert.equal(await page.locator("#build-information time").count(), 0);
    } finally { await browser.close(); }
  });
}
