// Render production card owners; the preview adds only fixture data and sheet layout.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { chromium } from "playwright";
import { createServer } from "vite";

const name = process.argv[2];
if (process.argv.length !== 3 || !/^[a-zA-Z0-9_-]+$/.test(name)) throw new Error("Provide one safe numbered capture name.");
const output = "/output/" + name;
await mkdir(output, { recursive: true });
const root = resolve("app");
const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { NotificationQueue } from '/src/ui/NotificationQueue.tsx';
import { ReferenceNotificationContext, useNotificationQueue } from '/src/ui/use-notification-queue.ts';
import { ColumnJobCard } from '/src/features/workspace/ColumnJobCard.tsx';
import { ColumnExecutionAttempt } from '/src/features/workspace/ColumnExecutionAttempt.tsx';
import { ColumnUploadDetails } from '/src/features/workspace/ColumnUploadDetails.tsx';
import { PersistedJobDetails } from '/src/features/job-details/PersistedJobDetails.tsx';
import { ResultDetails } from '/src/features/result-details/ResultDetails.tsx';
import '/src/styles/base.css';
import '/src/features/workspace/column-workspace.css';
document.documentElement.style.setProperty('--font-stack-ui','"Liberation Sans",sans-serif');
window.reviewSelections=[];
const jobs=[
 {description:'SECS 0.6.18 proxy fix real model qualification',jobRef:'job:90ee691d3'+'0'.repeat(43)+'0b9cc67f5703',analysisKindRef:'mol_from_1h_spectrum_formula',state:'closed',createdAt:'2026-11-01T12:00:00Z'},
 {description:'NMRPeak SDK qualification CHF',jobRef:'job:aaca33e6d'+'1'.repeat(43)+'fc799d6b6def',analysisKindRef:'mol_from_1h_13c_formula',state:'open',createdAt:'2026-11-01T12:00:00Z'}
];
const result='analysis_result:sha256:'+'a'.repeat(64);
const attempt='execution_attempt:sha256:'+'b'.repeat(64);
const upload='upload:sha256:'+'c'.repeat(64);
const provenance={providerRef:'provider:nmrpeak-fw-a',executionAttemptRef:attempt,createdAt:'2026-11-01T12:00:00Z',resultSchemaId:'nmrpeak.structure_candidates.result.v1',resultByteLength:1162,resultFingerprint:'sha256:'+'d'.repeat(64)};
function NotificationScope({children}) {
 const notices=useNotificationQueue();
 return <ReferenceNotificationContext.Provider value={notices.showReference}>{children}<NotificationQueue queue={notices.queue} dismiss={notices.dismiss} restorePageFocus={()=>document.querySelector('main').focus()} /></ReferenceNotificationContext.Provider>;
}
createRoot(document.getElementById('root')).render(<NotificationScope><main tabIndex={-1} className="column-workspace-root column-workspace">
 <section className="column-workspace__content"><h1>Workspace cards</h1>
  {jobs.map((job,index)=><ColumnJobCard key={job.jobRef} identityColorKey={0} source={{kind:'persisted',job}}
   activation={{label:'Select '+job.description,disabled:false,selected:index===0,onActivate:()=>window.reviewSelections.push(job.jobRef)}} />)}
  <ResultDetails reference={result} facts={provenance} mode="summary" href="/reference-navigation-proof" />
  <ColumnExecutionAttempt attempt={{executionAttemptRef:attempt,providerRef:provenance.providerRef,state:'failed',providerFailure:{code:'input_rejected',message:'The input does not contain the required spectra.'},providerCondition:null,updatedAt:'2026-11-01T12:05:00Z',startedAt:'2026-11-01T12:00:00Z'}} identityColorKey={0} />
 </section>
 <section className="column-workspace__content"><h1>Details cards</h1>
  <ColumnUploadDetails state={{status:'success',target:{scope:{projectRef:'project:alpha'},uploadRef:upload},upload:{uploadRef:upload,description:'4-chlorobenzylamine proton spectrum',byteLength:35899,createdAt:'2026-11-01T12:00:00Z',finalizedAt:'2026-11-01T12:05:00Z',creatorRef:'principal:user:demo'}}} identityColorKey={0} actions={null} description={<strong>4-chlorobenzylamine proton spectrum</strong>} />
  <PersistedJobDetails facts={{...jobs[1],projectRef:'project:alpha',submitterRef:'principal:user:demo',operationRef:'operation:'+'e'.repeat(64),requestFingerprint:'sha256:'+'f'.repeat(64),specificationFingerprint:'sha256:'+'0'.repeat(64)}} description={{kind:'read-only',value:jobs[1].description}} analysisInput={<pre>CHCl3</pre>} />
  <ResultDetails reference={result} facts={provenance} mode="detail" />
 </section>
</main></NotificationScope>);
`;
const css = `main.column-workspace{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));width:100%;height:auto;gap:24px;padding:24px}main>section{min-width:0}section>h1{font:500 16px/1.5 sans-serif;color:var(--color-text-muted)}`;
const server = await createServer({ root, cacheDir: "/tmp/vite-reference-cache", server: { host: "127.0.0.1", port: 5177, strictPort: true, fs: { allow: ["/work"] } },
  plugins: [{ name: "reference-review", resolveId(id) { if (id === "/reference-entry.tsx") return id; }, load(id) { if (id === "/reference-entry.tsx") return entry; }, configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (req.url === "/reference-review") { res.setHeader("Content-Type", "text/html"); res.end(await server.transformIndexHtml(req.url, '<html><head><style>' + css + '</style></head><body><div id="root"></div><script type="module" src="/reference-entry.tsx"></script></body></html>')); }
      else if (req.url === "/reference-navigation-proof") { res.setHeader("Content-Type", "text/html"); res.end("<title>Result navigation proof</title>Result navigation proof"); }
      else next();
    });
  } }] });
let browser;
try {
  await server.listen();
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 760, height: 3000 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("http://127.0.0.1:5177/reference-review");
  try { await page.locator(".detail-card[data-card-reference]").nth(6).waitFor({ timeout: 15000 }); }
  catch (error) { throw new Error("Production card preview did not render: " + errors.join("; "), { cause: error }); }
  await page.evaluate(() => document.fonts.ready);
  const measurements = {};
  for (const theme of ["light", "dark"]) {
    await page.evaluate(theme => document.documentElement.classList.toggle("dark-mode", theme === "dark"), theme);
    measurements[theme] = {};
    for (const [layout, width, fontSize] of [["normal", 760, 16], ["narrow", 640, 16], ["enlarged", 760, 32]]) {
      await page.setViewportSize({ width, height: 3000 });
      await page.evaluate(size => { document.documentElement.style.fontSize = size + "px"; }, fontSize);
      await page.waitForTimeout(250);
      await page.locator("main").screenshot({ path: output + "/" + theme + (layout === "normal" ? "" : "-" + layout) + ".png" });
      measurements[theme][layout] = await page.locator(".detail-card[data-card-reference]").evaluateAll(cards => cards.map(card => {
        const trigger = card.querySelector(".reference-button");
        const bounds = trigger.getBoundingClientRect();
        return { reference: card.dataset.cardReference, target: { width: bounds.width, height: bounds.height }, nestedInLink: trigger.closest("a") !== null, overflow: card.scrollWidth > card.clientWidth + 1 };
      }));
      if (measurements[theme][layout].some(card => card.nestedInLink || card.overflow || card.target.width < 24 || card.target.height < 24)) throw new Error("A production reference control violates its layout or link boundary.");
    }
    await page.setViewportSize({ width: 760, height: 3000 });
    await page.evaluate(() => { document.documentElement.style.fontSize = "16px"; });
    const card = page.locator(".column-workspace__interactive-card").first();
    const trigger = card.getByRole("button", { name: "Show Job reference" });
    await trigger.focus(); await trigger.press("Enter");
    const notice = page.getByRole("group", { name: "Job reference", exact: true }); await notice.waitFor();
    await notice.screenshot({ path: output + "/" + theme + "-reference-toast.png" });
    await page.evaluate(value => navigator.clipboard.writeText(value), "before-copy-" + theme);
    await notice.getByRole("button", { name: "Copy Job reference" }).click();
    const expected = "job:90ee691d3" + "0".repeat(43) + "0b9cc67f5703";
    await page.waitForFunction(async value => await navigator.clipboard.readText() === value, expected);
    await notice.getByRole("button", { name: /^Dismiss notification:/ }).click();
    await notice.waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Show Job reference");
    if ((await page.evaluate(() => window.reviewSelections)).length !== 0) throw new Error("Reference inspection selected the card.");
    const resultCard = page.locator(".result-details--summary");
    await resultCard.getByRole("button", { name: "Show Result reference" }).click();
    const resultNotice = page.getByRole("group", { name: "Result reference", exact: true });
    await resultNotice.getByRole("button", { name: /^Dismiss notification:/ }).click();
    const navigation = page.waitForEvent("popup"); await resultCard.getByRole("link").click();
    const linkedPage = await navigation; await linkedPage.waitForLoadState("domcontentloaded");
    if (!await linkedPage.getByText("Result navigation proof").count()) throw new Error("Result navigation was not preserved.");
    await linkedPage.close();
    measurements[theme].interaction = { copyExact: true, explicitDismiss: true, focusRestored: true, selectionUnchanged: true, resultNavigationPreserved: true };
  }
  if (errors.length) throw new Error(errors.join("; "));
  const inputs = ["scripts/capture-references.mjs", "src/ui/DetailCard.tsx", "src/ui/DetailCardHeader.tsx", "src/ui/card-reference.ts", "src/ui/NotificationQueue.tsx", "src/ui/notification-queue.ts", "src/ui/use-notification-queue.ts", "src/ui/notification-queue.css", "src/ui/icon-button.css", "src/ui/CopyValueButton.tsx", "src/ui/OpaqueIdentifier.tsx", "src/ui/detail-card.css", "src/features/workspace/ColumnJobCard.tsx", "src/features/workspace/column-workspace.css", "src/features/result-details/ResultDetails.tsx", "src/features/result-details/result-details.css", "src/styles/base.css", "src/styles/palette.css"];
  const sourceSha256 = Object.fromEntries(await Promise.all(inputs.map(async path => [path, createHash("sha256").update(await readFile(resolve(root, path))).digest("hex")])));
  await writeFile(output + "/capture.json", JSON.stringify({ baseCommit: process.env.UI_REVIEW_BASE_COMMIT, renderer: browser.version(), sourceSha256, fixtures: "Production card owners with synthetic data. Only sheet layout and the pinned renderer UI font are configured by this preview.", measurements }, null, 2) + "\n");
} finally { if (browser) await browser.close(); await server.close(); }
