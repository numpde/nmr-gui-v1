import assert from "node:assert/strict";
import { restoreUploadWorkspace, waitForSelectedUploads } from "./signed-upload-workflow.mjs";

export async function qualifyWorkspaceReentry(facts) {
  const previousTimeOrigin = await facts.page.evaluate(() => performance.timeOrigin);
  const response = await facts.page.reload();
  assert.equal(response.status(), 200);
  await facts.page.waitForFunction(previous => performance.timeOrigin !== previous, previousTimeOrigin);
  assert.equal(await facts.page.evaluate(() => typeof window.uploadProof), "undefined");
  await verifySavedWorkspace(facts);

  const page = await facts.page.context().newPage();
  try {
    page.setDefaultTimeout(10_000);
    page.setDefaultNavigationTimeout(10_000);
    assert.equal((await page.goto(facts.origin)).status(), 200);
    await verifySavedWorkspace({ ...facts, page });
  } finally { await page.close(); }
}

async function verifySavedWorkspace(facts) {
  const { page, origin, credentialText, uploadRef, jobRef, uploadDescription,
    jobDescription, specification, draftDescription, archive } = facts;
  await restoreUploadWorkspace(page, origin, credentialText);
  const uploads = page.getByRole("region", { name: "Uploads", exact: true });
  const uploadDetails = page.getByRole("region", { name: "Upload details", exact: true });
  await uploads.getByRole("button", { name: `Show Upload ${uploadRef}`, exact: true }).locator("..").click();
  await uploadDetails.getByLabel("Upload description", { exact: true }).waitFor();
  assert.equal(await uploadDetails.getByLabel("Upload description", { exact: true }).inputValue(), uploadDescription);
  const jobs = page.getByRole("region", { name: "Jobs", exact: true });
  await jobs.getByRole("button", { name: `Select ${jobDescription}`, exact: true }).locator("..").click();
  assert.equal(await jobs.getByRole("button", { name: `Select ${draftDescription}`, exact: true }).count(), 0);
  const details = page.getByRole("region", { name: "Job details", exact: true });
  await details.getByLabel("Job description", { exact: true }).waitFor();
  assert.equal(await details.getByLabel("Job description", { exact: true }).inputValue(), jobDescription);
  const input = details.getByRole("region", { name: "Analysis input", exact: true }).locator("pre");
  await input.waitFor();
  assert.equal(await input.textContent(), specification);
  await waitForSelectedUploads(details.getByRole("region", { name: "Job uploads", exact: true }), [uploadRef], [uploadDescription]);
  await page.locator('button[aria-busy="true"]').first().waitFor({ state: "detached" });
  await verifyPersistedFacts(page, { uploadRef, jobRef, uploadDescription, jobDescription, specification, archive });
}

async function verifyPersistedFacts(page, facts) {
  const { uploadRef, jobRef, uploadDescription, jobDescription, specification, archive } = facts;
  const metadata = await page.evaluate(ref => window.uploadProof.readMetadata(ref), uploadRef);
  assert.equal(metadata.description, uploadDescription);
  assert.equal(metadata.content_hash, archive.archiveHash);
  assert.equal(metadata.byte_length, archive.prepared.length);
  const job = await page.evaluate(ref => window.uploadProof.readJob(ref), jobRef);
  assert.equal(job.job.job_ref, jobRef);
  assert.equal(job.job.description, jobDescription);
  assert.equal(job.specification, specification);
  assert.deepEqual((await page.evaluate(ref => window.uploadProof.readAttachments(ref), jobRef)).upload_refs, [uploadRef]);
  await page.getByLabel("Upload proof file", { exact: true }).setInputFiles({
    name: "expected-upload.zip", mimeType: "application/zip", buffer: archive.prepared
  });
  assert.deepEqual(await page.evaluate(ref => window.uploadProof.download(ref), uploadRef), {
    byteLength: archive.prepared.length, contentHash: archive.archiveHash, bytesEqual: true
  });
}
