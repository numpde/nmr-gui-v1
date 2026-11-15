// Render the actual app in an isolated headless browser; no live profile or API is used.
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";

const name = process.argv[2];
if (process.argv.length !== 3 || !/^[a-zA-Z0-9_-]+$/.test(name)) throw new Error("Capture name must contain only letters, digits, underscores or hyphens.");
const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const output = "/output";
const inputs = ["src/ui/WelcomeDialog.tsx", "src/ui/welcome.md", "src/ui/welcome-dialog.css", "src/styles/base.css", "src/styles/palette.css"];
const hashes = Object.fromEntries(await Promise.all(inputs.map(async path => [path,
  createHash("sha256").update(await readFile(resolve(appRoot, path))).digest("hex")])));

function geometry() {
  const popup = document.querySelector(".welcome-dialog__popup");
  const body = popup.querySelector(".welcome-dialog__body");
  const close = popup.querySelector("button");
  const rect = element => element.getBoundingClientRect().toJSON();
  const appearance = element => {
    const style = getComputedStyle(element);
    return { color: style.color, background: style.backgroundColor, fontSize: style.fontSize, fontFamily: style.fontFamily, fontWeight: style.fontWeight, lineHeight: style.lineHeight };
  };
  return { viewport: { width: innerWidth, height: innerHeight }, popup: rect(popup), body: rect(body), close: rect(close),
    bodyScrollTop: body.scrollTop, bodyScrollHeight: body.scrollHeight, bodyClientHeight: body.clientHeight,
    horizontalOverflow: body.scrollWidth > body.clientWidth + 1,
    focus: { tag: document.activeElement.tagName, text: document.activeElement.textContent },
    fonts: [...document.fonts].map(font => ({ family: font.family, weight: font.weight, status: font.status })),
    appearance: { surface: appearance(popup), text: appearance(body.querySelector("p")), link: appearance(body.querySelector("a")), close: appearance(close) } };
}

async function openWelcome(page) {
  const dialog = page.getByRole("dialog", { name: "Welcome" });
  if (await dialog.count()) await dialog.getByRole("button", { name: "Continue" }).click();
  const about = page.getByRole("button", { name: "About", exact: true });
  await about.focus();
  await about.press("Enter");
  await dialog.waitFor();
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
  });
}

async function paintedFonts(page) {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send("DOM.enable");
    await cdp.send("CSS.enable");
    const { root } = await cdp.send("DOM.getDocument");
    const fonts = {};
    for (const selector of [".welcome-dialog__title", ".welcome-dialog__body h2", ".welcome-dialog__body p"]) {
      const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector });
      fonts[selector] = (await cdp.send("CSS.getPlatformFontsForNode", { nodeId })).fonts;
    }
    return fonts;
  } finally { await cdp.detach(); }
}

async function captureTheme(browser, theme) {
  const context = await browser.newContext({ viewport: { width: 720, height: 841 }, deviceScaleFactor: 2, colorScheme: theme });
  try {
    await context.route("http://127.0.0.1:5177/runtime-config.js", route => route.fulfill({
      contentType: "application/javascript",
      body: 'window.__NMR_GUI_RUNTIME_CONFIG__={nmrApiOrigin:"https://api.example.test",sourceCommit:null};'
    }));
    const page = await context.newPage();
    const failures = [];
    page.on("pageerror", error => failures.push(error.message));
    const consoleErrors = [];
    page.on("console", message => { if (message.type() === "error") consoleErrors.push(message.text()); });
    await page.goto("http://127.0.0.1:5177/v1b", { waitUntil: "networkidle" });
    try {
      await page.getByRole("dialog", { name: "Welcome" }).waitFor();
    } catch (error) {
      throw new Error(`Welcome did not render: ${[...failures, ...consoleErrors].join("; ") || await page.locator("body").innerText()}`, { cause: error });
    }
    await page.evaluate(() => document.fonts.ready);
    const screenshot = await page.screenshot({ path: `${output}/${name}-${theme}.png` });
    const desktop = { ...await page.evaluate(geometry), paintedFonts: await paintedFonts(page) };
    const layouts = [];
    for (const [width, height, fontSize] of [[320, 390, 16], [720, 841, 32], [320, 390, 32]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(size => { document.documentElement.style.fontSize = `${size}px`; }, fontSize);
      await openWelcome(page);
      layouts.push({ fontSize, ...await page.evaluate(geometry) });
    }
    if (failures.length) throw new Error(`Welcome render failed: ${failures.join("; ")}`);
    return { desktop, layouts, screenshotSha256: createHash("sha256").update(screenshot).digest("hex") };
  } finally { await context.close(); }
}

const server = await createServer({ root: appRoot, configFile: resolve(appRoot, "vite.config.ts"),
  cacheDir: "/tmp/vite-cache", server: { host: "127.0.0.1", port: 5177, strictPort: true, fs: { allow: ["/work"] } } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch();
  const themes = {};
  for (const theme of ["light", "dark"]) themes[theme] = await captureTheme(browser, theme);
  const manifest = { baseCommit: process.env.UI_REVIEW_BASE_COMMIT, renderer: await browser.version(), sourceSha256: hashes, themes };
  await writeFile(`${output}/${name}-capture.json`, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Captured ${name}-light.png and ${name}-dark.png from the actual welcome component.`);
} finally {
  if (browser) await browser.close();
  await server.close();
}
