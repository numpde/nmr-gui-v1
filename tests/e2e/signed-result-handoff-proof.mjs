import assert from "node:assert/strict";
import { qualifyResultContent } from "./signed-result-content-proof.mjs";
import { seedRecentlySeenWelcome } from "./returning-visitor-fixture.mjs";

export async function qualifyResultHandoff({ browser, context, origin, credentialText, jobRef, execution, content }) {
  const reads = observeResultReads(context, origin, jobRef, execution.analysisResultRef);
  const { workspace, viewer } = await openResult(context, origin, credentialText, execution.analysisResultRef);
  try {
    assert.equal(viewer.context(), context);
    assert.equal(await viewer.evaluate(() => window.opener), null);
    assert.equal(new URL(viewer.url()).pathname, `/v1b/jobs/${jobRef}/analysis-results/${execution.analysisResultRef}`);
    await qualifyResultContent(viewer, execution, content);
    await requireSignedResultReads(reads, viewer, jobRef, execution.analysisResultRef);
  } finally {
    await viewer.close();
    await workspace.close();
  }
  await qualifyUnavailableStorage({ browser, origin, credentialText, jobRef, execution, content });
}

async function qualifyUnavailableStorage({ browser, origin, credentialText, jobRef, execution, content }) {
  const context = await browser.newContext();
  await context.addInitScript(() => {
    window.resultProofStorageAvailable = false;
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = (...argumentsForOpen) => {
      if (!window.resultProofStorageAvailable) throw new DOMException("Browser storage unavailable in this test.", "SecurityError");
      return open(...argumentsForOpen);
    };
  });
  const reads = observeResultReads(context, origin, jobRef, execution.analysisResultRef);
  try {
    const { workspace, viewer } = await openResult(context, origin, credentialText, execution.analysisResultRef);
    const error = viewer.getByRole("alert");
    await error.waitFor();
    console.log("Result credential-storage failure:", await error.innerText());
    assert.match(await error.innerText(), /could not read the saved credential/);
    assert.equal(await viewer.getByRole("link", { name: "Open workspace", exact: true }).getAttribute("href"), "/");
    assert.equal(reads.filter(read => read.page === viewer).length, 0,
      "A viewer without credential storage must not send Job or result requests.");
    await workspace.evaluate(() => { window.resultProofStorageAvailable = true; });
    await workspace.getByRole("button", { name: /^Retry saving / }).click();
    await workspace.getByRole("button", { name: /^Retry saving / }).waitFor({ state: "detached" });
    await viewer.evaluate(() => { window.resultProofStorageAvailable = true; });
    await viewer.getByRole("button", { name: "Retry", exact: true }).click();
    await qualifyResultContent(viewer, execution, content);
    await requireSignedResultReads(reads, viewer, jobRef, execution.analysisResultRef);
  } finally { await context.close(); }
}

async function openResult(context, origin, credentialText, analysisResultRef) {
  const workspace = await context.newPage();
  await seedRecentlySeenWelcome(workspace);
  workspace.setDefaultTimeout(10_000);
  await workspace.goto(new URL("/v1b", origin).href);
  await workspace.getByLabel("Use a credential", { exact: true }).fill(credentialText);
  await workspace.getByRole("button", { name: "Import", exact: true }).click();
  await workspace.getByRole("button", { name: /^Show projects for / }).locator("..").click();
  await workspace.getByRole("button", { name: "Select Project project:user-demo", exact: true }).locator("..").click();
  await workspace.getByRole("button", { name: "Select Signed lifecycle successful provider candidate", exact: true }).locator("..").click();
  await workspace.getByRole("button", { name: "Refresh results", exact: true }).and(workspace.locator(":enabled")).click();
  const [viewer] = await Promise.all([
    workspace.waitForEvent("popup"),
    workspace.getByRole("link", { name: `Open Result ${analysisResultRef}`, exact: true }).click()
  ]);
  viewer.setDefaultTimeout(10_000);
  return { workspace, viewer };
}

function observeResultReads(context, origin, jobRef, resultRef) {
  const reads = [];
  const paths = [`/v1/jobs/${jobRef}`, `/v1/jobs/${jobRef}/analysis-results/${resultRef}`];
  context.on("request", request => {
    const url = new URL(request.url());
    if (url.origin === origin && paths.includes(url.pathname) && request.method() === "GET") {
      reads.push({ request, page: request.frame().page(), path: url.pathname,
        signature: request.headers()["signature-input"] });
    }
  });
  return reads;
}

async function requireSignedResultReads(reads, viewer, jobRef, resultRef) {
  const viewerReads = reads.filter(read => read.page === viewer);
  assert.deepEqual(viewerReads.map(read => read.path), [`/v1/jobs/${jobRef}`, `/v1/jobs/${jobRef}/analysis-results/${resultRef}`]);
  for (const read of viewerReads) {
    assert.equal((await read.request.response())?.status(), 200);
    assert.ok(read.signature, "The viewer must make its own signed API reads.");
  }
}
