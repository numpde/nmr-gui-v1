import { readApiContract } from "../../app/scripts/api-contract-inputs.mjs";
/** Shared signed Upload operations and assertions; no browser APIs or transport responses are replaced here. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { access, readFile } from "node:fs/promises";
import { build } from "vite";
import { ZipReader, Uint8ArrayReader, Uint8ArrayWriter } from "@zip.js/zip.js";

// Include every byte value and cross common buffer boundaries in every browser.
export const uploadSourceBytes = Buffer.from(Array.from({ length: 65_793 }, (_, index) => index % 256));

export function observeWorkspaceMutations(context, origin) {
  const mutations = [];
  context.on("request", request => {
    const url = new URL(request.url());
    if (url.origin === origin && ["POST", "PUT", "PATCH", "DELETE"].includes(request.method()) &&
        (/^\/v1\/(jobs|uploads)(\/|$)/.test(url.pathname) &&
          !/\/(read-capability|attachment-capability)$/.test(url.pathname) ||
         request.method() === "PUT" && /^\/upload\/v1\/uploads\/[^/]+\/bytes$/.test(url.pathname))) {
      mutations.push({ request, method: request.method(), path: url.pathname, body: request.postData() });
    }
  });
  return mutations;
}

export async function readUploadScenario() {
  assert.equal(process.env.NMR_SIGNED_JOB_LIFECYCLE_PROVIDER_CREDENTIAL, undefined);
  assert.equal(process.env.NMR_SIGNED_JOB_LIFECYCLE_SIGN_REQUEST_EXAMPLE, undefined);
  await assert.rejects(() => access("/run/nmr-lifecycle/provider-signing.private.json"), { code: "ENOENT" });
  return {
    origin: requiredEnvironment("NMR_SIGNED_JOB_LIFECYCLE_ORIGIN"),
    credentialText: await readFile(requiredEnvironment("NMR_SIGNED_JOB_LIFECYCLE_USER_CREDENTIAL"), "utf8")
  };
}

export async function openUploadWorkspace(page, origin, credentialText) {
  page.setDefaultTimeout(10_000);
  page.setDefaultNavigationTimeout(10_000);
  await page.goto(origin);
  await installUploadProof(page, origin, credentialText);
  await page.getByLabel("Use a credential", { exact: true }).fill(credentialText);
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await selectUploadProject(page);
}

export async function restoreUploadWorkspace(page, origin, credentialText) {
  await installUploadProof(page, origin, credentialText);
  await page.getByRole("button", { name: /^Show projects for / }).waitFor();
  assert.equal(await page.getByLabel("Use a credential", { exact: true }).inputValue(), "",
    "Restoring a saved credential must leave the import field empty.");
  await selectUploadProject(page);
}

async function installUploadProof(page, origin, credentialText) {
  const fixtureUrl = `${origin}/__upload-proof.js`;
  const fixtureCode = await browserFixtureBundle();
  await page.unroute(fixtureUrl);
  await page.route(fixtureUrl, (route) => route.fulfill({
    contentType: "text/javascript", body: fixtureCode
  }));
  await page.addScriptTag({ url: fixtureUrl });
  await page.evaluate(async (text) => {
    window.uploadProof = await NmrUploadProof.createUploadProof(text);
  }, credentialText);

}

async function selectUploadProject(page) {
  const user = page.getByRole("button", { name: /^Show projects for / });
  await user.and(page.locator(":enabled:not([aria-disabled=true])")).waitFor();
  await user.locator("..").click();
  await page.getByRole("button", { name: "Select Project project:user-demo", exact: true }).waitFor();
  await page.getByRole("button", { name: "Select Project project:user-demo", exact: true }).locator("..").click();
  await page.locator('button[aria-busy="true"]').first().waitFor({ state: "detached" });
}

export async function waitForSelectedUploads(region, references, descriptions) {
  await region.getByRole("button", { name: "Edit upload selection", exact: true }).waitFor();
  const selected = region.getByRole("list", { name: "Selected uploads", exact: true });
  assert.equal(await selected.getByRole("listitem").count(), references.length);
  assert.deepEqual((await selected.getByRole("listitem").evaluateAll(items => items.map(item => item.title))).sort(), references.slice().sort());
  for (const description of descriptions) await selected.getByText(description, { exact: true }).waitFor();
}

/** Verifies the archive the GUI actually prepared, before submitting those exact bytes. */
export async function prepareUpload(page, description) {
  const uploadsColumn = page.getByRole("region", { name: "Uploads", exact: true });
  const uploadDetails = page.getByRole("region", { name: "Upload details", exact: true });
  const bytes = uploadSourceBytes;
  await uploadsColumn.getByRole("button", { name: "Add upload", exact: true }).click();
  await waitForVisibleColumn(page, "upload-details");
  await uploadDetails.getByText("Choose a file, or drop one file or folder here. Files and folders are packaged as ZIP archives. ZIP files are checked and may be recompressed.", { exact: true }).waitFor();
  await uploadDetails.getByLabel("Choose file to upload", { exact: true }).setInputFiles({
    name: "gui-upload-épreuve.bin", mimeType: "application/octet-stream", buffer: bytes
  });
  await uploadDetails.getByLabel("New Upload description", { exact: true }).fill(description);
  await uploadDetails.getByRole("button", { name: "Upload file", exact: true }).and(page.locator(":enabled")).waitFor();
  const prepared = Buffer.from(await uploadDetails.getByLabel("Choose file to upload", { exact: true }).evaluate(
    async input => Array.from(new Uint8Array(await input.files[0].arrayBuffer()))
  ));
  const archive = new ZipReader(new Uint8ArrayReader(prepared), { useWebWorkers: false });
  try {
    const entries = await archive.getEntries();
    assert.deepEqual(entries.map(entry => entry.filename), ["gui-upload-épreuve.bin"]);
    assert.deepEqual(Buffer.from(await entries[0].getData(new Uint8ArrayWriter())), bytes);
  } finally { await archive.close(); }
  const archiveHash = `sha256:${createHash("sha256").update(prepared).digest("hex")}`;
  await page.getByLabel("Upload proof file", { exact: true }).setInputFiles({
    name: "expected-upload.zip", mimeType: "application/zip", buffer: prepared
  });
  return { prepared, archiveHash };
}

/** Observe the resource the browser publishes without relying on retained DevTools response bodies. */
export async function submitUpload(page, origin, action) {
  const [reservationStatus, transfer] = await Promise.all([
    page.waitForResponse(response => response.request().method() === "POST" && response.url() === `${origin}/v1/uploads`)
      .then(response => response.status()),
    page.waitForRequest(request => {
      const url = new URL(request.url());
      return request.method() === "PUT" && url.origin === origin &&
        url.pathname.startsWith("/upload/v1/uploads/") && url.pathname.endsWith("/bytes");
    }),
    action()
  ]);
  assert.equal(reservationStatus, 201);
  return decodeURIComponent(new URL(transfer.url()).pathname.split("/").at(-2));
}

/** Publication includes settled GUI reads before the independent signed metadata check. */
export async function verifyUploadPublication(page, uploadRef, { prepared, archiveHash }) {
  const uploadsColumn = page.getByRole("region", { name: "Uploads", exact: true });
  const uploadDetails = page.getByRole("region", { name: "Upload details", exact: true });
  await uploadsColumn.getByRole("button", { name: "Add upload", exact: true }).and(page.locator(":enabled")).waitFor();
  assert.equal(await uploadDetails.getByRole("button", { name: "Upload file", exact: true }).count(), 0);
  // Independent fixture reads follow the GUI's automatic refreshes, avoiding
  // accidental admission contention outside the controlled retry scenario.
  await page.locator('button[aria-busy="true"]').first().waitFor({ state: "detached" });
  const metadata = await page.evaluate((ref) => window.uploadProof.readMetadata(ref), uploadRef);
  assert.equal(metadata.content_hash, archiveHash);
  assert.equal(metadata.byte_length, prepared.length);
  const downloaded = await page.evaluate(ref => window.uploadProof.download(ref), uploadRef);
  assert.deepEqual(downloaded, { byteLength: prepared.length, contentHash: archiveHash, bytesEqual: true });
}

/** The user action must produce a completed browser download containing the stored bytes. */
export async function qualifyUploadDownload(page, uploadRef, expectedBytes) {
  const details = page.getByRole("region", { name: "Upload details", exact: true });
  const pending = page.waitForEvent("popup").then(async popup => ({ popup, download: await popup.waitForEvent("download") }));
  await details.getByRole("button", { name: "Download file", exact: true }).click();
  const { popup, download } = await pending;
  assert.equal(await download.failure(), null);
  assert.equal(download.suggestedFilename(), "gui-upload-épreuve.bin.zip");
  const path = await download.path();
  assert.ok(path, "The browser must complete the download.");
  assert.deepEqual(await readFile(path), expectedBytes);
  assert.equal(await popup.evaluate(() => window.opener), null);
  await popup.close();
}

/** Exercises the same local editing and signed-save contract regardless of browser engine. */
export async function qualifyUploadDescription(page, origin, uploadRef, description) {
  const uploads = page.getByRole("region", { name: "Uploads", exact: true });
  const details = page.getByRole("region", { name: "Upload details", exact: true });
  const field = details.getByLabel("Upload description", { exact: true });
  await field.fill("Unsent description");
  await uploads.getByRole("button", { name: "Add upload", exact: true }).click();
  await details.getByLabel("New Upload description", { exact: true }).waitFor();
  await uploads.getByRole("button", { name: `Show Upload ${uploadRef}`, exact: true }).locator("..").click();
  await waitForVisibleColumn(page, "upload-details");
  assert.equal(await field.inputValue(), "Unsent description");
  await uploads.getByRole("button", { name: "Select Upload submission", exact: true }).locator("..").click();
  await details.getByRole("button", { name: "Cancel", exact: true }).click();
  assert.equal(await field.inputValue(), "Unsent description");
  await details.getByRole("button", { name: "Reset to saved description", exact: true }).click();
  assert.equal(await field.inputValue(), description);

  let invalidSaves = 0;
  const countInvalidSave = request => {
    if (request.method() === "PATCH" && request.url() === `${origin}/v1/uploads/${uploadRef}`) invalidSaves += 1;
  };
  page.on("request", countInvalidSave);
  try {
    const contract = readApiContract("public");
    const { maxLength } = contract.components.schemas.UploadDescription;
    assert.ok(Number.isSafeInteger(maxLength) && maxLength >= 0, "The Upload description fixture needs the published length bound.");
    // Browsers can remove NUL during text entry; oversized text reaches validation in both engines.
    const invalidDescription = "x".repeat(maxLength + 1);
    await field.fill(invalidDescription);
    assert.equal(await field.inputValue(), invalidDescription);
    await details.getByRole("button", { name: "Save description", exact: true }).click();
    await page.getByRole("region", { name: "Notifications", exact: true }).getByText(/Upload description is invalid/).waitFor();
    assert.equal(await field.evaluate(element => document.activeElement === element), true);
    assert.equal(invalidSaves, 0, "Invalid description must not reach signing transport.");
    await qualifyUploadDetailsLayout(page, details);
  } finally { page.off("request", countInvalidSave); }

  await field.fill(`${description} updated`);
  const [response] = await Promise.all([
    page.waitForResponse(response => response.request().method() === "PATCH" && response.url() === `${origin}/v1/uploads/${uploadRef}`),
    details.getByRole("button", { name: "Save description", exact: true }).click()
  ]);
  assert.equal(response.status(), 200);
  await waitForSavedDescription(page, `${description} updated`);
  await page.locator('button[aria-busy="true"]').first().waitFor({ state: "detached" });
  assert.equal((await page.evaluate(ref => window.uploadProof.readMetadata(ref), uploadRef)).description, `${description} updated`);
}

export async function waitForSavedDescription(page, description) {
  const details = page.getByRole("region", { name: "Upload details", exact: true });
  await details.locator('button[aria-label="Save description"][aria-busy="false"]').waitFor();
  await page.getByRole("region", { name: "Uploads", exact: true }).getByText(description, { exact: true }).waitFor();
}

async function browserFixtureBundle() {
  const results = await build({
    configFile: false,
    logLevel: "silent",
    build: {
      write: false,
      minify: false,
      lib: {
        entry: "/work/tests/e2e/signed-upload-browser.mjs",
        name: "NmrUploadProof",
        formats: ["iife"]
      }
    }
  });
  assert.equal(results.length, 1, "Upload fixture must produce one library format.");
  const [result] = results;
  assert.equal(result.output.length, 1, "Upload fixture must produce one browser script.");
  assert.equal(result.output[0].type, "chunk");
  return result.output[0].code;
}


export function requiredEnvironment(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required for the Upload browser proof.`);
  return value;
}

export async function waitForVisibleColumn(page, column) {
  await page.waitForFunction((id) => {
    const viewport = document.querySelector(".column-workspace-viewport");
    const destination = document.querySelector(`[data-workspace-column="${id}"]`);
    if (!(viewport instanceof HTMLElement) || !(destination instanceof HTMLElement)) return false;
    const bounds = viewport.getBoundingClientRect();
    const target = destination.getBoundingClientRect();
    return target.left >= bounds.left - 1 && target.right <= bounds.left + viewport.clientWidth + 1;
  }, column);
}

export async function qualifyUploadDetailsLayout(page, details) {
  const originalViewport = page.viewportSize();
  for (const theme of ["dark", "light"]) {
    await page.emulateMedia({ colorScheme: theme });
    await page.waitForFunction(mode => document.documentElement.classList.contains(`${mode}-mode`), theme);
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      const summary = details.locator(".detail-summary");
      await summary.scrollIntoViewIfNeeded();
      const geometry = await summary.evaluate(element => ({
        width: element.clientWidth, content: element.scrollWidth,
        fieldWidth: element.querySelector("textarea").getBoundingClientRect().width,
        cardWidth: element.getBoundingClientRect().width
      }));
      assert.ok(geometry.width > 0 && geometry.content <= geometry.width + 1, `${theme} ${width}: summary must fit its column`);
      assert.ok(geometry.fieldWidth <= geometry.cardWidth, `${theme} ${width}: description must fit its summary`);
      const notification = page.getByRole("region", { name: "Notifications", exact: true });
      assert.equal(await notification.evaluate(element => element.scrollWidth <= element.clientWidth + 1), true,
        `${theme} ${width}: long Upload references must wrap in notifications`);
    }
  }
  await page.setViewportSize(originalViewport);
}
