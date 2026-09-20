import assert from "node:assert/strict";
import { createHash, X509Certificate } from "node:crypto";
import { access, readFile } from "node:fs/promises";
import test from "node:test";
import { replaceSuccessResponse } from "./response-loss.mjs";
import { qualifyUploadDeletion } from "./signed-upload-deletion-proof.mjs";
import { qualifyUploadNotificationFocus } from "./signed-upload-notification-proof.mjs";
import { qualifyUploadDownloadCancellation } from "./signed-upload-cancellation-proof.mjs";
import { chromium } from "playwright";
import { build } from "vite";
import { ZipReader, Uint8ArrayReader, Uint8ArrayWriter } from "@zip.js/zip.js";

test("browser publishes, recovers and attaches bytes against the real Upload store", {
  timeout: 90_000
}, async (t) => {
  assert.equal(process.env.NMR_SIGNED_JOB_LIFECYCLE_PROVIDER_CREDENTIAL, undefined);
  assert.equal(process.env.NMR_SIGNED_JOB_LIFECYCLE_SIGN_REQUEST_EXAMPLE, undefined);
  await assert.rejects(() => access("/run/nmr-lifecycle/provider-signing.private.json"), { code: "ENOENT" });
  const origin = requiredEnvironment("NMR_SIGNED_JOB_LIFECYCLE_ORIGIN");
  const credentialText = await readFile(
    requiredEnvironment("NMR_SIGNED_JOB_LIFECYCLE_USER_CREDENTIAL"), "utf8"
  );
  const certificate = new X509Certificate(await readFile(
    requiredEnvironment("NMR_SIGNED_JOB_LIFECYCLE_TLS_CERTIFICATE")
  ));
  const pin = createHash("sha256").update(
    certificate.publicKey.export({ type: "spki", format: "der" })
  ).digest("base64");
  const browser = await chromium.launch({
    args: [`--ignore-certificate-errors-spki-list=${pin}`]
  });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(10_000);
    page.setDefaultNavigationTimeout(10_000);
    await page.goto(origin);
    const fixtureUrl = `${origin}/__upload-proof.js`;
    const fixtureCode = await browserFixtureBundle();
    await page.route(fixtureUrl, (route) => route.fulfill({
      contentType: "text/javascript", body: fixtureCode
    }));
    await page.addScriptTag({ url: fixtureUrl });
    await page.evaluate(async (text) => {
      window.uploadProof = await NmrUploadProof.createUploadProof(text);
    }, credentialText);

    // Include every byte value and cross common buffer boundaries.
    const bytes = Buffer.from(Array.from({ length: 65_793 }, (_, index) => index % 256));
    const contentHash = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
    await page.getByLabel("Credential JSON", { exact: true }).fill(credentialText);
    await page.getByRole("button", { name: "Import", exact: true }).click();
    await page.getByRole("button", { name: /^Show projects for / }).locator("..").click();
    await page.getByRole("button", { name: "Select Project project:user-demo", exact: true }).waitFor();
    await page.getByRole("button", { name: "Select Project project:user-demo", exact: true }).locator("..").click();
    await page.locator('button[aria-busy="true"]').first().waitFor({ state: "detached" });
    const uploadsColumn = page.getByRole("region", { name: "Uploads", exact: true });
    const uploadDetails = page.getByRole("region", { name: "Upload details", exact: true });
    // Substitute the OS dialog only; the production downloader writes through a real filesystem stream.
    await page.evaluate(() => {
      window.showSaveFilePicker = async ({ suggestedName }) => {
        const root = await navigator.storage.getDirectory();
        return root.getFileHandle(suggestedName, { create: true });
      };
    });
    const guiUploadRefs = [];
    for (const losePublication of [false, true]) {
      await uploadsColumn.getByRole("button", { name: "Add upload", exact: true }).click();
      await waitForVisibleColumn(page, "upload-details");
      await uploadDetails.getByLabel("Choose file to upload", { exact: true }).setInputFiles({
        name: "gui-upload-proof.bin", mimeType: "application/octet-stream", buffer: bytes
      });
      await uploadDetails.getByLabel("New Upload description", { exact: true }).fill(
        losePublication ? "GUI lost publication response" : "GUI byte proof"
      );
      await uploadDetails.getByRole("button", { name: "Upload file", exact: true }).and(page.locator(":enabled")).waitFor();
      const prepared = Buffer.from(await uploadDetails.getByLabel("Choose file to upload", { exact: true }).evaluate(
        async input => Array.from(new Uint8Array(await input.files[0].arrayBuffer()))
      ));
      const archive = new ZipReader(new Uint8ArrayReader(prepared), { useWebWorkers: false });
      try {
        const entries = await archive.getEntries();
        assert.deepEqual(entries.map(entry => entry.filename), ["gui-upload-proof.bin"]);
        assert.deepEqual(Buffer.from(await entries[0].getData(new Uint8ArrayWriter())), bytes);
      } finally { await archive.close(); }
      const archiveHash = `sha256:${createHash("sha256").update(prepared).digest("hex")}`;
      await page.getByLabel("Upload proof file", { exact: true }).setInputFiles({
        name: "expected-upload.zip", mimeType: "application/zip", buffer: prepared
      });
      const submit = () => uploadDetails.getByRole("button", { name: "Upload file", exact: true }).click();
      const [response] = await Promise.all([
        page.waitForResponse((response) => response.request().method() === "POST" && response.url() === `${origin}/v1/uploads`),
        (async () => {
          if (losePublication) {
            await replaceSuccessResponse(page, `${origin}/upload/v1/uploads/*/bytes`, "PUT", 201, submit);
            await uploadDetails.getByRole("button", { name: "Finalize upload", exact: true }).click();
          } else {
            await submit();
          }
        })()
      ]);
      assert.equal(response.status(), 201);
      const receipt = await response.json();
      guiUploadRefs.push(receipt.upload_ref);
      await uploadsColumn.getByRole("button", { name: "Add upload", exact: true }).and(page.locator(":enabled")).waitFor();
      assert.equal(await uploadDetails.getByRole("button", { name: "Upload file", exact: true }).count(), 0);
      // Independent fixture reads follow the GUI's automatic refreshes, avoiding
      // accidental admission contention outside the controlled retry scenario.
      await page.locator('button[aria-busy="true"]').first().waitFor({ state: "detached" });
      const metadata = await page.evaluate((ref) => window.uploadProof.readMetadata(ref), receipt.upload_ref);
      assert.equal(metadata.content_hash, archiveHash);
      assert.equal(metadata.byte_length, prepared.length);
      await uploadDetails.getByRole("button", { name: "Download file", exact: true }).click();
      await page.getByRole("region", { name: "Notifications", exact: true }).getByText(`Upload ${receipt.upload_ref}: File saved.`, { exact: true }).waitFor();
      const downloaded = Buffer.from(await page.evaluate(async ref => {
        const root = await navigator.storage.getDirectory();
        const handle = await root.getFileHandle(`upload-${ref.slice("upload:sha256:".length)}.bin`);
        return Array.from(new Uint8Array(await (await handle.getFile()).arrayBuffer()));
      }, receipt.upload_ref));
      assert.deepEqual(downloaded, prepared);
      assert.equal(`sha256:${createHash("sha256").update(downloaded).digest("hex")}`, archiveHash);
      if (!losePublication) await qualifyUploadDownloadCancellation({ page, uploadRef: receipt.upload_ref });
      const changedDescription = losePublication ? "GUI lost publication response" : "GUI byte proof";
      if (!losePublication) {
        let invalidSaves = 0;
        const countInvalidSave = request => {
          if (request.method() === "PATCH" && request.url() === `${origin}/v1/uploads/${receipt.upload_ref}`) invalidSaves += 1;
        };
        page.on("request", countInvalidSave);
        try {
          const field = uploadDetails.getByLabel("Upload description", { exact: true });
          await field.fill("invalid\u0000description");
          await uploadDetails.getByRole("button", { name: "Save description", exact: true }).click();
          await page.getByRole("region", { name: "Notifications", exact: true }).getByText(/Upload description is invalid/).waitFor();
          assert.equal(await field.evaluate(element => document.activeElement === element), true);
          assert.equal(invalidSaves, 0, "Invalid description must not reach signing transport.");
          await qualifyUploadDetailsLayout(page, uploadDetails);
        } finally { page.off("request", countInvalidSave); }
      }
      await uploadDetails.getByLabel("Upload description", { exact: true }).fill(`${changedDescription} updated`);
      const saveDescription = () => uploadDetails.getByRole("button", { name: "Save description", exact: true }).click();
      if (losePublication) {
        let saves = 0;
        const countSave = request => {
          if (request.method() === "PATCH" && request.url() === `${origin}/v1/uploads/${receipt.upload_ref}`) saves += 1;
        };
        page.on("request", countSave);
        try {
          await replaceSuccessResponse(page, `${origin}/v1/uploads/${receipt.upload_ref}`, "PATCH", 200, saveDescription);
          await uploadDetails.getByRole("button", { name: "Read current description", exact: true }).waitFor();
          assert.equal(await uploadDetails.getByRole("button", { name: "Save description", exact: true }).isDisabled(), true);
          await uploadDetails.getByRole("button", { name: "Read current description", exact: true }).click();
          await uploadDetails.getByText(/The current description was read/).waitFor();
          assert.equal(saves, 1, "Description recovery must read without replaying PATCH.");
          assert.equal(await uploadDetails.getByRole("button", { name: "Save description", exact: true }).isDisabled(), true);
          await uploadDetails.getByRole("button", { name: "Forget description recovery", exact: true }).click();
        } finally { page.off("request", countSave); }
      } else await saveDescription();
      await uploadDetails.locator('button[aria-label="Save description"][aria-busy="false"]').waitFor().catch(async error => {
        console.error("Description save screen:", await uploadDetails.innerText(), await page.getByRole("region", { name: "Notifications", exact: true }).innerText());
        throw error;
      });
      await uploadsColumn.getByText(`${changedDescription} updated`, { exact: true }).waitFor();
      if (!losePublication) await qualifyUploadNotificationFocus({ page, origin,
        uploadRef: receipt.upload_ref, description: `${changedDescription} updated` });
      // Restore the description used by the attachment assertions below.
      await uploadDetails.getByLabel("Upload description", { exact: true }).fill(changedDescription);
      await uploadDetails.getByRole("button", { name: "Save description", exact: true }).click();
      await uploadDetails.locator('button[aria-label="Save description"][aria-busy="false"]').waitFor().catch(async error => {
        console.error("Description save screen:", await uploadDetails.innerText(), await page.getByRole("region", { name: "Notifications", exact: true }).innerText());
        throw error;
      });
      await page.locator('button[aria-busy="true"]').first().waitFor({ state: "detached" });
      const replay = await page.evaluate((ref) => window.uploadProof.finalize(ref), receipt.upload_ref);
      assert.deepEqual(replay, { uploadRef: receipt.upload_ref, byteLength: prepared.length, contentHash: archiveHash, replayed: true });
    }
    t.diagnostic("Production Upload details published, downloaded exact bytes, handled cancellation during file closing, edited descriptions, and recovered publication. The file picker and close timing were controlled; writes used real filesystem streams.");

    const jobRef = await page.evaluate(() => window.uploadProof.createJob());
    const jobReadSignatures = [];
    const countJobReads = (request) => {
      if (request.method() === "GET" && request.url().startsWith(`${origin}/v1/jobs?`)) {
        jobReadSignatures.push(request.headers()["signature-input"]);
      }
    };
    page.on("request", countJobReads);
    try {
      await replaceSuccessResponse(page, `${origin}/v1/jobs?*`, "GET", 200,
        () => page.getByRole("button", { name: "Refresh jobs", exact: true }).click(), 503);
      await replaceSuccessResponse(page, `${origin}/v1/jobs/${jobRef}/providers`, "GET", 200,
        () => page.getByRole("button", { name: "Select Browser Upload attachment proof", exact: true }).locator("..").click());
    } finally {
      page.off("request", countJobReads);
    }
    assert.equal(jobReadSignatures.length, 2, "Jobs must recover without a manual second refresh.");
    assert.ok(jobReadSignatures.every(Boolean));
    assert.notEqual(jobReadSignatures[0], jobReadSignatures[1], "Retries must receive fresh signatures accepted by the API.");
    t.diagnostic("Production Jobs recovered from HTTP 503 using a fresh signed request accepted by the real API.");
    const jobDetails = page.getByRole("region", { name: "Job details", exact: true });
    const jobProviders = jobDetails.getByRole("region", { name: "Job providers", exact: true });
    const providerFailure = jobProviders.getByRole("alert");
    await providerFailure.waitFor({ state: "visible" });
    assert.match(await providerFailure.innerText(), /Could not load provider selection/);
    const errorBounds = await providerFailure.boundingBox();
    assert.ok(errorBounds !== null && errorBounds.width > 100 && errorBounds.height > 12,
      "Read failure must occupy visible space, not a clipped status label.");
    await jobProviders.getByRole("button", { name: "Load provider selection", exact: true }).click();
    await jobProviders.getByRole("button", { name: "Edit provider selection", exact: true }).waitFor();
    assert.equal(await providerFailure.count(), 0);
    t.diagnostic("Provider read failure was visible and cleared after a successful signed read.");
    const jobUploads = jobDetails.getByRole("region", { name: "Job uploads", exact: true });
    await jobUploads.getByText("No uploads selected.", { exact: true }).waitFor();
    // An unchanged edit is already represented by disabled Save. The summary
    // continues to answer which items are selected, without extra narration.
    for (const [noun, column] of [["provider", "providers"], ["upload", "uploads"]]) {
      const selection = jobDetails.getByRole("region", { name: `Job ${column}`, exact: true });
      const summary = selection.locator(".column-job-selection-summary");
      const observed = await summary.innerText();
      await selection.getByRole("button", { name: `Edit ${noun} selection`, exact: true }).click();
      await waitForVisibleColumn(page, column);
      assert.equal(await selection.getByRole("button", { name: `Save ${noun} selection`, exact: true }).isDisabled(), true);
      assert.equal(await summary.innerText(), observed);
      await selection.getByRole("button", { name: `Cancel ${noun} selection edit`, exact: true }).click();
      assert.equal(await summary.innerText(), observed);
    }
    await jobDetails.getByRole("button", { name: "Edit upload selection", exact: true }).click();
    await waitForVisibleColumn(page, "uploads");
    t.diagnostic("Both selection editors revealed their destination columns before any card interaction.");
    await uploadsColumn.getByRole("checkbox", { name: `Use ${guiUploadRefs[0]} for this Job`, exact: true }).check();
    assert.deepEqual((await page.evaluate((ref) => window.uploadProof.readAttachments(ref), jobRef)).upload_refs, [],
      "Checkbox edits must remain local until Save.");
    await jobDetails.getByRole("button", { name: "Cancel upload selection edit", exact: true }).click();
    await jobUploads.getByText("No uploads selected.", { exact: true }).waitFor();
    await jobDetails.getByRole("button", { name: "Edit upload selection", exact: true }).click();
    await uploadsColumn.getByRole("checkbox", { name: `Use ${guiUploadRefs[0]} for this Job`, exact: true }).check();
    await jobDetails.getByRole("button", { name: "Save upload selection", exact: true }).click();
    await waitForSelectedUploads(jobUploads, [guiUploadRefs[0]], ["GUI byte proof"]);
    await page.getByRole("region", { name: "Notifications", exact: true }).getByText("Upload selection saved.", { exact: true }).waitFor();
    let replacementCount = 0;
    const countReplacements = (request) => {
      if (request.method() === "PUT" && request.url() === `${origin}/v1/jobs/${jobRef}/uploads`) replacementCount += 1;
    };
    page.on("request", countReplacements);
    try {
      await jobDetails.getByRole("button", { name: "Edit upload selection", exact: true }).click();
      await uploadsColumn.getByRole("checkbox", { name: `Use ${guiUploadRefs[1]} for this Job`, exact: true }).check();
      await replaceSuccessResponse(page, `${origin}/v1/jobs/${jobRef}/uploads`, "PUT", 200,
        () => jobDetails.getByRole("button", { name: "Save upload selection", exact: true }).click());
      await jobDetails.getByText("Attachment update unconfirmed", { exact: true }).waitFor();
      await jobDetails.getByRole("button", { name: "Load upload selection", exact: true }).click();
      await waitForSelectedUploads(jobUploads, guiUploadRefs, ["GUI byte proof", "GUI lost publication response"]);
      assert.equal(await jobDetails.getByRole("button", { name: "Forget attachment recovery", exact: true }).count(), 0);
      const guiAttachments = await page.evaluate((ref) => window.uploadProof.readAttachments(ref), jobRef);
      assert.deepEqual(guiAttachments.upload_refs.slice().sort(), guiUploadRefs.slice().sort());
      assert.equal(replacementCount, 1, "Attachment recovery must read back without replaying PUT.");
    } finally {
      page.off("request", countReplacements);
    }
    t.diagnostic("Production attachment controls preserved the complete set and recovered lost PUT success by readback.");

    await jobDetails.getByRole("button", { name: "Edit upload selection", exact: true }).click();
    await uploadsColumn.getByRole("checkbox", { name: `Use ${guiUploadRefs[0]} for this Job`, exact: true }).uncheck();
    await jobDetails.getByRole("button", { name: "Save upload selection", exact: true }).click();
    await waitForSelectedUploads(jobUploads, [guiUploadRefs[1]], ["GUI lost publication response"]);
    const detachedSet = await page.evaluate((ref) => window.uploadProof.readAttachments(ref), jobRef);
    assert.deepEqual(detachedSet.upload_refs, [guiUploadRefs[1]]);
    t.diagnostic("Production detachment removed only the selected Upload from the complete set.");
    await qualifyUploadDeletion({ page, origin, jobRef, refs: guiUploadRefs });
    console.log("Upload proof facts:", JSON.stringify({
      jobRef, guiUploadRefs, sourceByteLength: bytes.length, sourceContentHash: contentHash
    }));
  } finally {
    await browser.close();
  }
});

async function waitForSelectedUploads(region, references, descriptions) {
  await region.getByRole("button", { name: "Edit upload selection", exact: true }).waitFor();
  const selected = region.getByRole("list", { name: "Selected uploads", exact: true });
  assert.equal(await selected.getByRole("listitem").count(), references.length);
  assert.deepEqual((await selected.getByRole("listitem").evaluateAll((items) => items.map((item) => item.title))).sort(), references.slice().sort());
  for (const description of descriptions) await selected.getByText(description, { exact: true }).waitFor();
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


function requiredEnvironment(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required for the Upload browser proof.`);
  return value;
}

async function waitForVisibleColumn(page, column) {
  await page.waitForFunction((id) => {
    const viewport = document.querySelector(".column-workspace-viewport");
    const destination = document.querySelector(`[data-workspace-column="${id}"]`);
    if (!(viewport instanceof HTMLElement) || !(destination instanceof HTMLElement)) return false;
    const bounds = viewport.getBoundingClientRect();
    const target = destination.getBoundingClientRect();
    return target.left >= bounds.left - 1 && target.right <= bounds.left + viewport.clientWidth + 1;
  }, column);
}

async function qualifyUploadDetailsLayout(page, details) {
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
