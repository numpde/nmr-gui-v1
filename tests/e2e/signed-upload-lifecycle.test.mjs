import { seedRecentlySeenWelcome } from "./returning-visitor-fixture.mjs";
import { referenceCard } from "./reference-card.mjs";
import { lookup } from "node:dns/promises";
import assert from "node:assert/strict";
import { createHash, X509Certificate } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { replaceSuccessResponse } from "./response-loss.mjs";
import { qualifyUploadDeletion } from "./signed-upload-deletion-proof.mjs";
import { qualifyUploadNotificationFocus } from "./signed-upload-notification-proof.mjs";
import { qualifyUploadDownloadFailure } from "./signed-upload-download-failure-proof.mjs";
import { qualifyUploadDownloadCancellation } from "./signed-upload-cancellation-proof.mjs";
import { qualifyWorkspaceReentry } from "./signed-workspace-reentry-proof.mjs";
import { qualifyConcurrentDescriptions } from "./signed-concurrent-description-proof.mjs";
import { chromium } from "playwright";
import { workspaceBrowsers } from "./workspace-browsers.mjs";
import { readUploadScenario, openUploadWorkspace, prepareUpload, submitUpload, verifyUploadPublication, qualifyUploadDescription, qualifyUploadDownload,
  waitForSavedDescription, waitForVisibleColumn, waitForSelectedUploads, observeWorkspaceMutations, requiredEnvironment, uploadSourceBytes } from "./signed-upload-workflow.mjs";

test("chromium: unavailable ZIP preparation asks for reload without publishing bytes", { timeout: 40_000 }, async () => {
  const { origin, credentialText } = await readUploadScenario();
  const browser = await launchUploadBrowser(chromium);
  try {
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    const page = await context.newPage();
    await seedRecentlySeenWelcome(page);
    const mutations = observeWorkspaceMutations(context, origin);
    await openUploadWorkspace(page, origin, credentialText);
    let loads = 0;
    const chunk = `${origin}/assets/upload-zip-writer-*.js`;
    page.on("request", request => { if (request.url().startsWith(`${origin}/assets/upload-zip-writer-`)) loads++; });
    await page.route(chunk, route => route.abort());
    await page.getByRole("region", { name: "Uploads", exact: true })
      .getByRole("button", { name: "Add upload", exact: true }).click();
    await waitForVisibleColumn(page, "upload-details");
    const details = page.getByRole("region", { name: "Upload details", exact: true });
    const input = details.getByLabel("Choose file to upload", { exact: true });
    const source = { name: "spectrum.jdx", mimeType: "text/plain", buffer: Buffer.from("##TITLE=Example\n##END=\n") };
    const message = "Upload preparation in Project project:user-demo: Upload preparation could not load. Reload this page, then select the file or folder again.";
    const notifications = page.getByRole("region", { name: "Notifications", exact: true });
    const notice = notifications.getByText(message, { exact: true });
    await input.setInputFiles(source);
    await notice.waitFor();
    assert.ok(loads > 0);
    await notifications.getByRole("button", { name: `Dismiss notification: ${message}`, exact: true }).click();
    await notice.waitFor({ state: "detached" });
    await input.setInputFiles(source);
    await notice.waitFor();
    await details.getByText("Preparing upload", { exact: true }).waitFor({ state: "hidden" });
    assert.equal(await details.getByRole("button", { name: "Upload file", exact: true }).and(page.locator(":enabled")).count(), 0);
    assert.deepEqual(mutations, [], "failed preparation must not reserve or publish an Upload");
    await page.unroute(chunk);
    await openUploadWorkspace(page, origin, credentialText);
    await page.getByRole("region", { name: "Uploads", exact: true })
      .getByRole("button", { name: "Add upload", exact: true }).click();
    await waitForVisibleColumn(page, "upload-details");
    await input.setInputFiles(source);
    await details.getByRole("button", { name: "Upload file", exact: true }).and(page.locator(":enabled")).waitFor();
    assert.deepEqual(mutations, [], "recovered preparation must still wait for explicit publication");
  } finally { await browser.close(); }
});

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
  const browser = await launchUploadBrowser(chromium, [`--ignore-certificate-errors-spki-list=${pin}`]);
  try {
    const page = await browser.newPage();
    await seedRecentlySeenWelcome(page);
    await openUploadWorkspace(page, origin, credentialText);

    const bytes = uploadSourceBytes;
    const contentHash = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
    const uploadsColumn = page.getByRole("region", { name: "Uploads", exact: true });
    const uploadDetails = page.getByRole("region", { name: "Upload details", exact: true });
    const guiUploadRefs = [];
    for (const losePublication of [false, true]) {
      const changedDescription = losePublication ? "GUI lost publication response" : "GUI byte proof";
      const { prepared, archiveHash } = await prepareUpload(page, changedDescription);
      const submit = () => uploadDetails.getByRole("button", { name: "Upload file", exact: true }).click();
      const uploadRef = await submitUpload(page, origin, async () => {
        if (losePublication) {
          await replaceSuccessResponse(page, `${origin}/upload/v1/uploads/*/bytes`, "PUT", 201, submit);
          await uploadDetails.getByRole("button", { name: "Finalize upload", exact: true }).click();
        } else {
          await submit();
        }
      });
      assert.equal(guiUploadRefs.includes(uploadRef), false, "Each submission must publish its own reserved Upload.");
      guiUploadRefs.push(uploadRef);
      await verifyUploadPublication(page, uploadRef, { prepared, archiveHash });
      await qualifyUploadDownload(page, uploadRef, prepared);
      if (!losePublication) await qualifyUploadDownloadCancellation({ page, uploadRef });
      if (!losePublication) await qualifyUploadDescription(page, origin, uploadRef, changedDescription);
      if (losePublication) {
        await uploadDetails.getByLabel("Upload description", { exact: true }).fill(`${changedDescription} updated`);
        const saveDescription = () => uploadDetails.getByRole("button", { name: "Save description", exact: true }).click();
        let saves = 0;
        const countSave = request => {
          if (request.method() === "PATCH" && request.url() === `${origin}/v1/uploads/${uploadRef}`) saves += 1;
        };
        page.on("request", countSave);
        try {
          await replaceSuccessResponse(page, `${origin}/v1/uploads/${uploadRef}`, "PATCH", 200, saveDescription);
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
        uploadRef, description: `${changedDescription} updated` });
      // Restore the description used by the attachment assertions below.
      await uploadDetails.getByLabel("Upload description", { exact: true }).fill(changedDescription);
      await uploadDetails.getByRole("button", { name: "Save description", exact: true }).click();
      await waitForSavedDescription(page, changedDescription);
      await page.locator('button[aria-busy="true"]').first().waitFor({ state: "detached" });
      const replay = await page.evaluate((ref) => window.uploadProof.finalize(ref), uploadRef);
      assert.deepEqual(replay, { uploadRef, byteLength: prepared.length, contentHash: archiveHash, replayed: true });
    }
    t.diagnostic("Production Upload details published, completed native downloads with exact bytes, cancelled before browser handoff, edited descriptions, and recovered publication. Browser download APIs were not replaced.");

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
  test(`${browserType.name()}: saved Upload and Job state survives navigation, reload and a new tab`, { timeout: 90_000 }, async () => {
    const { origin, credentialText } = await readUploadScenario();
    const browser = await launchUploadBrowser(browserType);
    try {
      const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 700 } });
      const page = await context.newPage();
      await seedRecentlySeenWelcome(page);
      await openUploadWorkspace(page, origin, credentialText);
      const description = `Upload-to-job handoff (${browserType.name()})`;
      const archive = await prepareUpload(page, description);
      const uploadDetails = page.getByRole("region", { name: "Upload details", exact: true });
      const uploads = page.getByRole("region", { name: "Uploads", exact: true });
      const jobs = page.getByRole("region", { name: "Jobs", exact: true });
      const jobDetails = page.getByRole("region", { name: "Job details", exact: true });
      const uploadRef = await submitUpload(page, origin,
        () => uploadDetails.getByRole("button", { name: "Upload file", exact: true }).click());
      await verifyUploadPublication(page, uploadRef, archive);

      const mutations = observeWorkspaceMutations(page.context(), origin);
      const unsavedUploadDescription = `${description} — unsaved upload edit`;
      await uploadDetails.getByLabel("Upload description", { exact: true }).fill(unsavedUploadDescription);
      const analysis = referenceCard(page.getByRole("region", { name: "Analyses", exact: true }), "mol_from_1h_peaks")
        .getByRole("button", { name: /^Select / });
      await activateReadyButtonWithKeyboard(analysis);
      await activateReadyButtonWithKeyboard(jobs.getByRole("button", { name: "Add job", exact: true }));
      const jobDescription = `${description} — saved job`;
      const specification = "Analysis input for the published Upload.\nKeep this text unchanged.";
      await jobDetails.getByLabel("New Job description", { exact: true }).fill(jobDescription);
      await jobDetails.getByRole("textbox", { name: "Analysis input", exact: true }).fill(specification);
      await page.keyboard.press("Tab");
      assert.equal(await jobDetails.getByRole("button", { name: "Create job", exact: true })
        .evaluate(button => document.activeElement === button), true,
      "Keyboard traversal from analysis input must reach the submission action.");
      const [creation, jobRead] = await Promise.all([
        page.waitForResponse(response => response.request().method() === "POST" && response.url() === `${origin}/v1/jobs`),
        page.waitForRequest(request => request.method() === "GET" &&
          new URL(request.url()).origin === origin && /^\/v1\/jobs\/[^/]+$/.test(new URL(request.url()).pathname)),
        page.keyboard.press("Enter")
      ]);
      assert.equal(creation.status(), 201);
      const jobRef = decodeURIComponent(new URL(jobRead.url()).pathname.split("/")[3]);
      const jobUploads = jobDetails.getByRole("region", { name: "Job uploads", exact: true });
      await jobUploads.getByText("No uploads selected.", { exact: true }).waitFor();
      await activateReadyButtonWithKeyboard(jobUploads.getByRole("button", { name: "Edit upload selection", exact: true }));
      const attachment = uploads.getByRole("checkbox", { name: `Use ${uploadRef} for this Job`, exact: true });
      await attachment.press("Space");
      assert.equal(await attachment.isChecked(), true);
      await activateReadyButtonWithKeyboard(jobUploads.getByRole("button", { name: "Save upload selection", exact: true }));
      await waitForSelectedUploads(jobUploads, [uploadRef], [description]);

      await activateReadyButtonWithKeyboard(jobs.getByRole("button", { name: "Add job", exact: true }));
      const draftDescription = `${description} — independent job draft`;
      const draftSpecification = "Unsubmitted input must stay with this draft.";
      await jobDetails.getByLabel("New Job description", { exact: true }).fill(draftDescription);
      await jobDetails.getByRole("textbox", { name: "Analysis input", exact: true }).fill(draftSpecification);
      await activateReadyButtonWithKeyboard(jobs.getByRole("button", { name: `Select ${jobDescription}`, exact: true }));
      await waitForSelectedUploads(jobUploads, [uploadRef], [description]);
      await activateReadyButtonWithKeyboard(jobUploads.getByRole("button", { name: "Edit upload selection", exact: true }));
      await attachment.press("Space");
      assert.equal(await attachment.isChecked(), false);
      const draft = jobs.getByRole("button", { name: "Select Job submission", exact: true });
      assert.equal(await draft.isDisabled(), true, "Changing targets during attachment editing must be blocked.");
      await activateReadyButtonWithKeyboard(jobUploads.getByRole("button", { name: "Cancel upload selection edit", exact: true }));
      await waitForSelectedUploads(jobUploads, [uploadRef], [description]);
      await activateReadyButtonWithKeyboard(draft);
      assert.equal(await jobDetails.getByLabel("New Job description", { exact: true }).inputValue(), draftDescription);
      assert.equal(await jobDetails.getByRole("textbox", { name: "Analysis input", exact: true }).inputValue(), draftSpecification);
      await activateReadyButtonWithKeyboard(uploads.getByRole("button", { name: `Show Upload ${uploadRef}`, exact: true }));
      assert.equal(await uploadDetails.getByLabel("Upload description", { exact: true }).inputValue(), unsavedUploadDescription);

      await activateReadyButtonWithKeyboard(jobs.getByRole("button", { name: `Select ${jobDescription}`, exact: true }));
      await activateReadyButtonWithKeyboard(jobDetails.getByRole("button", { name: "Refresh job details", exact: true }));
      await waitForSelectedUploads(jobUploads, [uploadRef], [description]);
      await page.locator('button[aria-busy="true"]').first().waitFor({ state: "detached" });
      assert.deepEqual((await page.evaluate(ref => window.uploadProof.readAttachments(ref), jobRef)).upload_refs, [uploadRef]);
      assert.equal((await page.evaluate(ref => window.uploadProof.readMetadata(ref), uploadRef)).description, description);
      await activateReadyButtonWithKeyboard(draft);
      assert.equal(await jobDetails.getByLabel("New Job description", { exact: true }).inputValue(), draftDescription);
      assert.equal(await jobDetails.getByRole("textbox", { name: "Analysis input", exact: true }).inputValue(), draftSpecification);
      await activateReadyButtonWithKeyboard(jobs.getByRole("button", { name: `Select ${jobDescription}`, exact: true }));
      await waitForSelectedUploads(jobUploads, [uploadRef], [description]);
      await activateReadyButtonWithKeyboard(jobUploads.getByRole("button", { name: "Edit upload selection", exact: true }));
      await attachment.uncheck();
      assert.equal(await attachment.isChecked(), false);
      await qualifyWorkspaceReentry({ page, origin, credentialText, uploadRef, jobRef,
        uploadDescription: description, jobDescription, specification, draftDescription, archive });
      assert.equal(mutations.length, 2, "Navigation, reload and a new tab must not publish unsaved edits or repeat mutations.");
      assert.deepEqual(mutations.map(({ method, path }) => ({ method, path })), [
        { method: "POST", path: "/v1/jobs" }, { method: "PUT", path: `/v1/jobs/${jobRef}/uploads` }
      ]);
      assert.equal(JSON.parse(mutations[0].body).description, jobDescription);
      assert.equal(JSON.parse(mutations[0].body).specification, specification);
      assert.deepEqual(JSON.parse(mutations[1].body).upload_refs, [uploadRef]);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
      await qualifyConcurrentDescriptions({ page, origin, credentialText, jobRef, uploadRef,
        jobDescription, uploadDescription: description });
    } finally { await browser.close(); }
  });

  test(`${browserType.name()}: shared signed Upload workflow with native browser APIs`, { timeout: 60_000 }, async t => {
    const { origin, credentialText } = await readUploadScenario();
    const browser = await launchUploadBrowser(browserType);
    try {
      // The isolated scenario owns a disposable TLS certificate; this context never reaches a live API.
      const page = await browser.newPage({ ignoreHTTPSErrors: true });
      await seedRecentlySeenWelcome(page);
      await openUploadWorkspace(page, origin, credentialText);
      const description = `Shared Upload workflow (${browserType.name()})`;
      const archive = await prepareUpload(page, description);
      const details = page.getByRole("region", { name: "Upload details", exact: true });
      const uploadRef = await submitUpload(page, origin,
        () => details.getByRole("button", { name: "Upload file", exact: true }).click());
      await verifyUploadPublication(page, uploadRef, archive);
      await qualifyUploadDownload(page, uploadRef, archive.prepared);
      await qualifyUploadDownloadCancellation({ page, uploadRef });
      await qualifyUploadDownloadFailure(page, uploadRef);
      await qualifyUploadDescription(page, origin, uploadRef, description);
      t.diagnostic("The same archive, publication, native file download, local-edit, signed-save and layout assertions ran without replacing browser APIs.");
    } finally { await browser.close(); }
  });
}

async function activateReadyButtonWithKeyboard(button) {
  await button.and(button.page().locator(":enabled:not([aria-disabled=true])")).waitFor();
  await button.press("Enter");
}

/** Resolve the API's canonical localhost name inside this disposable Docker topology. */
async function launchUploadBrowser(browserType, chromiumArguments = []) {
  const { address } = await lookup("gateway");
  switch (browserType.name()) {
    case "chromium":
      return browserType.launch({ args: [
        `--host-resolver-rules=MAP nmr.localhost ${address}`, ...chromiumArguments
      ] });
    case "firefox":
      // This isolated Firefox process routes DNS to the fixture gateway,
      // including .localhost names that otherwise resolve to browser loopback.
      // Keep URL, TLS and signing authority intact, and retain a separate client IP.
      return browserType.launch({ firefoxUserPrefs: { "network.dns.forceResolve": address } });
    default:
      throw new Error(`The disposable Upload topology has no hostname mapping for ${browserType.name()}.`);
  }
}
