import assert from "node:assert/strict";
import { createHash, X509Certificate } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { replaceSuccessResponse } from "./response-loss.mjs";
import { qualifyUploadDeletion } from "./signed-upload-deletion-proof.mjs";
import { qualifyUploadNotificationFocus } from "./signed-upload-notification-proof.mjs";
import { qualifyUploadDownloadCancellation } from "./signed-upload-cancellation-proof.mjs";
import { chromium } from "playwright";
import { workspaceBrowsers } from "./workspace-browsers.mjs";
import { readUploadScenario, openUploadWorkspace, prepareUpload, verifyUploadPublication, qualifyUploadDescription,
  waitForSavedDescription, waitForVisibleColumn, requiredEnvironment, uploadSourceBytes } from "./signed-upload-workflow.mjs";

test("chromium: controlled Upload response loss, streaming and recovery", {
  timeout: 90_000
}, async (t) => {
  const { origin, credentialText } = await readUploadScenario();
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
    await openUploadWorkspace(page, origin, credentialText);

    const bytes = uploadSourceBytes;
    const contentHash = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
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
      const changedDescription = losePublication ? "GUI lost publication response" : "GUI byte proof";
      const { prepared, archiveHash } = await prepareUpload(page, changedDescription);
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
      await verifyUploadPublication(page, receipt.upload_ref, { prepared, archiveHash });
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
      if (!losePublication) await qualifyUploadDescription(page, origin, receipt.upload_ref, changedDescription);
      if (losePublication) {
        await uploadDetails.getByLabel("Upload description", { exact: true }).fill(`${changedDescription} updated`);
        const saveDescription = () => uploadDetails.getByRole("button", { name: "Save description", exact: true }).click();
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
      }
      await waitForSavedDescription(page, `${changedDescription} updated`);
      if (!losePublication) await qualifyUploadNotificationFocus({ page, origin,
        uploadRef: receipt.upload_ref, description: `${changedDescription} updated` });
      // Restore the description used by the attachment assertions below.
      await uploadDetails.getByLabel("Upload description", { exact: true }).fill(changedDescription);
      await uploadDetails.getByRole("button", { name: "Save description", exact: true }).click();
      await waitForSavedDescription(page, changedDescription);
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

for (const browserType of workspaceBrowsers) {
  test(`${browserType.name()}: shared signed Upload workflow with native browser APIs`, { timeout: 60_000 }, async t => {
    const { origin, credentialText } = await readUploadScenario();
    const browser = await browserType.launch();
    try {
      // The isolated scenario owns a disposable TLS certificate; this context never reaches a live API.
      const page = await browser.newPage({ ignoreHTTPSErrors: true });
      await openUploadWorkspace(page, origin, credentialText);
      const description = `Shared Upload workflow (${browserType.name()})`;
      const archive = await prepareUpload(page, description);
      const details = page.getByRole("region", { name: "Upload details", exact: true });
      const [response] = await Promise.all([
        page.waitForResponse(response => response.request().method() === "POST" && response.url() === `${origin}/v1/uploads`),
        details.getByRole("button", { name: "Upload file", exact: true }).click()
      ]);
      assert.equal(response.status(), 201);
      const { upload_ref: uploadRef } = await response.json();
      await verifyUploadPublication(page, uploadRef, archive);
      await qualifyNativeDownloadAvailability(page, origin, uploadRef, t);
      await qualifyUploadDescription(page, origin, uploadRef, description);
      t.diagnostic("The same archive, publication, local-edit, signed-save and layout assertions ran without replacing browser APIs. Fixture byte verification does not establish native file-download support.");
    } finally { await browser.close(); }
  });
}

/** Capability observation is distinct from successful saving through a substituted destination. */
async function qualifyNativeDownloadAvailability(page, origin, uploadRef, t) {
  const pickerAvailable = await page.evaluate(() => typeof window.showSaveFilePicker === "function");
  if (pickerAvailable) {
    t.diagnostic("Native save picker API is present. Headless availability coverage does not exercise the OS dialog or prove a native file save.");
    return;
  }
  const details = page.getByRole("region", { name: "Upload details", exact: true });
  let accessRequests = 0;
  const countAccess = request => {
    if (request.url() === `${origin}/v1/uploads/${uploadRef}/read-capability`) accessRequests += 1;
  };
  page.on("request", countAccess);
  try {
    await details.getByRole("button", { name: "Download file", exact: true }).click();
    const notifications = page.getByRole("region", { name: "Notifications", exact: true });
    const unavailable = notifications.getByText(/This browser cannot stream downloads to a file/);
    await unavailable.waitFor();
    assert.equal(accessRequests, 0, "Unavailable file saving must stop before requesting download access.");
    assert.equal(await notifications.getByText(`Upload ${uploadRef}: File saved.`, { exact: true }).count(), 0);
    await notifications.getByRole("button", { name: /Dismiss notification:.*This browser cannot stream downloads/ }).click();
    await unavailable.waitFor({ state: "detached" });
    t.diagnostic("PRODUCT GAP: native file download is unavailable. This checks truthful failure reporting and no access request, not successful downloading.");
  } finally { page.off("request", countAccess); }
}

async function waitForSelectedUploads(region, references, descriptions) {
  await region.getByRole("button", { name: "Edit upload selection", exact: true }).waitFor();
  const selected = region.getByRole("list", { name: "Selected uploads", exact: true });
  assert.equal(await selected.getByRole("listitem").count(), references.length);
  assert.deepEqual((await selected.getByRole("listitem").evaluateAll((items) => items.map((item) => item.title))).sort(), references.slice().sort());
  for (const description of descriptions) await selected.getByText(description, { exact: true }).waitFor();
}
