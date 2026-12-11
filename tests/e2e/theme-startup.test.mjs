import assert from "node:assert/strict";
import test from "node:test";
import { workspaceBrowsers } from "./workspace-browsers.mjs";

const origins = ["http://127.0.0.1:8080", "http://127.0.0.1:5177"];
const documents = ["/v1b", "/about", "/providers"];

async function openBeforePageScripts(context, url, expectedStatus = 200) {
  const page = await context.newPage();
  let release;
  const pendingScripts = new Promise(resolve => { release = resolve; });
  await page.addInitScript(() => {
    new PerformanceObserver(list => {
      if (list.getEntries().some(entry => entry.name === "first-contentful-paint")) {
        window.themeAtFirstPaint = getComputedStyle(document.documentElement).colorScheme;
        window.themeBackgroundAtFirstPaint = getComputedStyle(document.documentElement).backgroundColor;
      }
    }).observe({ type: "paint", buffered: true });
  });
  await page.route("**/*", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.resourceType() === "script" && !["/src/theme.js", "/src/startup-guard.js"].includes(path)) {
      await pendingScripts;
    }
    await route.continue();
  });
  const response = await page.goto(url, { waitUntil: "commit" });
  assert.equal(response.status(), expectedStatus);
  return {
    page,
    close: async () => {
      release();
      await page.unrouteAll({ behavior: "wait" });
      await page.close();
    }
  };
}

for (const browserType of workspaceBrowsers) {
  for (const origin of origins) {
    test(`${browserType.name()}: ${origin} paints each GUI document in its selected theme while page scripts wait`, { timeout: 60_000 }, async () => {
      const browser = await browserType.launch();
      try {
        const darkBackgrounds = new Map();
        for (const [mode, system, expected] of [["dark", "light", "dark"], ["light", "dark", "light"], ["system", "dark", "dark"]]) {
          const context = await browser.newContext({ colorScheme: system });
          await context.addInitScript(mode => { localStorage.setItem("theme", mode); }, mode);
          try {
            for (const path of documents) {
              const opened = await openBeforePageScripts(context, origin + path);
              try {
                await opened.page.waitForFunction(() => window.themeAtFirstPaint !== undefined);
                assert.equal(await opened.page.evaluate(() => window.themeAtFirstPaint), expected, path);
                const background = await opened.page.evaluate(() => window.themeBackgroundAtFirstPaint);
                if (mode === "dark") darkBackgrounds.set(path, background);
                else if (mode === "light") assert.notEqual(background, darkBackgrounds.get(path), "Light and dark must paint different backgrounds");
                else assert.equal(background, darkBackgrounds.get(path), "System dark must paint the same palette as explicit dark");
                await opened.page.emulateMedia({ colorScheme: "light" });
                const afterSystemChange = mode === "system" ? "light" : expected;
                await opened.page.waitForFunction(theme => getComputedStyle(document.documentElement).colorScheme === theme, afterSystemChange);
              } finally { await opened.close(); }
            }
          } finally { await context.close(); }
        }
      } finally { await browser.close(); }
    });
  }

  test(`${browserType.name()}: SPA destinations and denied storage retain a themed first paint`, { timeout: 60_000 }, async () => {
    const browser = await browserType.launch();
    const context = await browser.newContext({ colorScheme: "dark" });
    await context.addInitScript(() => {
      Object.defineProperty(window, "localStorage", { get() { throw new DOMException("Storage unavailable", "SecurityError"); } });
    });
    try {
      for (const [path, status] of [["/", 200], ["/v1a", 200], ["/unknown", 404],
        ["/v1b/jobs/job:theme/analysis-results/analysis_result:sha256:" + "a".repeat(64), 200]]) {
        const opened = await openBeforePageScripts(context, origins[0] + path, status);
        try {
          await opened.page.waitForFunction(() => window.themeAtFirstPaint !== undefined);
          assert.equal(await opened.page.evaluate(() => window.themeAtFirstPaint), "dark", path);
        } finally { await opened.close(); }
      }
    } finally { await context.close(); await browser.close(); }
  });

  test(`${browserType.name()}: public pages synchronize theme changes before their page scripts load`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    const context = await browser.newContext({ colorScheme: "dark" });
    const opened = [];
    try {
      for (const path of documents) {
        const document = await openBeforePageScripts(context, origins[0] + path);
        opened.push(document);
        await document.page.waitForFunction(() => window.themeAtFirstPaint !== undefined);
      }
      await opened[0].page.evaluate(() => window.__NMR_GUI_THEME__.set("light"));
      for (const document of opened) {
        await document.page.waitForFunction(() => getComputedStyle(window.document.documentElement).colorScheme === "light");
      }
      await opened[0].page.evaluate(() => localStorage.clear());
      for (const document of opened.slice(1)) {
        await document.page.waitForFunction(() => getComputedStyle(window.document.documentElement).colorScheme === "dark");
      }
    } finally {
      for (const document of opened) await document.close();
      await context.close();
      await browser.close();
    }
  });

  test(`${browserType.name()}: a failed early controller leaves workspace recovery available`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage();
      await page.route("**/src/theme.js", route => route.fulfill({ status: 503, body: "Unavailable" }));
      await page.goto(origins[0] + "/v1b", { waitUntil: "domcontentloaded" });
      await page.getByRole("heading", { name: "Workspace unavailable", exact: true }).waitFor();
      assert.equal(await page.getByRole("button", { name: "Reload page", exact: true }).isVisible(), true);
      assert.equal(await page.getByRole("textbox", { name: "Use a credential", exact: true }).count(), 0);
    } finally { await browser.close(); }
  });
}
