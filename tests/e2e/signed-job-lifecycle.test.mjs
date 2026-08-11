import assert from "node:assert/strict";
import {
  createHash,
  X509Certificate
} from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { chromium } from "playwright";
import { createSignedLifecycleProviderRequests } from "./signed-job-lifecycle-provider-requests.mjs";

const ORIGIN = requiredEnvironment("NMR_SIGNED_JOB_LIFECYCLE_ORIGIN");
const USER_CREDENTIAL_PATH = requiredEnvironment(
  "NMR_SIGNED_JOB_LIFECYCLE_USER_CREDENTIAL"
);
const PROVIDER_CREDENTIAL_PATH = requiredEnvironment(
  "NMR_SIGNED_JOB_LIFECYCLE_PROVIDER_CREDENTIAL"
);
const TLS_CERTIFICATE_PATH = requiredEnvironment(
  "NMR_SIGNED_JOB_LIFECYCLE_TLS_CERTIFICATE"
);
const SIGN_REQUEST_EXAMPLE_PATH = requiredEnvironment(
  "NMR_SIGNED_JOB_LIFECYCLE_SIGN_REQUEST_EXAMPLE"
);
const PROJECT_REF = "project:user-demo";
const ANALYSIS_KIND_REF = "mol_from_1h_peaks";
const PROVIDER_REF = "provider:dev";
const UPDATED_DESCRIPTION = "Signed lifecycle description updated by the GUI";
const SUCCESSFUL_SPECIFICATION = JSON.stringify({
  fixture: "signed-job-lifecycle",
  candidate: "success"
});
const PROVIDER_ATTEMPT_KEY = "signed-job-lifecycle-success";
const RESULT_SCHEMA_ID = "nmr.result.signed_job_lifecycle.v1";
const RESULT_TEXT = JSON.stringify({
  fixture: "signed-job-lifecycle",
  candidates: [
    { rank: 1, smiles: "CCO" },
    { rank: 2, smiles: "C[C@H](O)C(=O)O" },
    { rank: 3, smiles: "c1ccccc1" }
  ]
});
const EXPECTED_ORIGIN = new URL(ORIGIN).origin;

test("qualifies one signed Job lifecycle against the real API", {
  timeout: 60_000
}, async () => {
  const [userCredentialText, certificateText] = await Promise.all([
    readFile(USER_CREDENTIAL_PATH, "utf8"),
    readFile(TLS_CERTIFICATE_PATH, "utf8")
  ]);
  const browser = await chromium.launch({
    args: [`--ignore-certificate-errors-spki-list=${certificateSpkiPin(certificateText)}`]
  });
  try {
    const page = await browser.newPage();
    const providerRequests = createSignedLifecycleProviderRequests({
      credentialPath: PROVIDER_CREDENTIAL_PATH,
      origin: ORIGIN,
      page,
      signingExamplePath: SIGN_REQUEST_EXAMPLE_PATH
    });
    await page.goto(ORIGIN);
    await publishProviderAdvertisement(providerRequests);
    await importCredential(page, userCredentialText);
    await selectProjectAndAnalysisKind(page);
    await loadProviderDirectory(page);

    const successfulJobRef = await createAndOpenJob(page, {
      description: "Signed lifecycle successful provider candidate",
      specification: SUCCESSFUL_SPECIFICATION
    });
    await selectProvider(page, successfulJobRef);
    await completeProviderExecution(
      page,
      providerRequests,
      successfulJobRef
    );

    const cancelledJobRef = await createAndOpenJob(page, {
      description: "Signed lifecycle cancellation candidate",
      specification: '{"fixture":"signed-job-lifecycle","candidate":"cancel"}'
    });
    await updateDescription(page, UPDATED_DESCRIPTION);
    await selectProvider(page, cancelledJobRef);
    await cancelJob(page, cancelledJobRef);

    const deletedJobRef = await createAndOpenJob(page, {
      description: "Signed lifecycle deletion candidate",
      specification: '{"fixture":"signed-job-lifecycle","candidate":"delete"}'
    });
    await deleteJob(page, deletedJobRef);

    await refreshJobs(page);
    const cancelledJob = jobOption(page, cancelledJobRef);
    await assertVisible(cancelledJob);
    await assertVisible(cancelledJob.getByText(UPDATED_DESCRIPTION, { exact: true }));
    await assertVisible(cancelledJob.getByText("❌ Cancelled", { exact: true }));
    await assertCount(jobOption(page, deletedJobRef), 0);
    await openJob(page, cancelledJobRef);
    await assertSelectedProvider(page, cancelledJobRef);
  } finally {
    await browser.close();
  }
});

async function importCredential(page, credentialText) {
  await page.getByRole("textbox", { name: "Credential JSON", exact: true }).fill(credentialText);
  await page.getByRole("button", { name: "Import typed JSON" }).click();
  await assertVisible(page.getByText(/Credential ready/));
}

async function selectProjectAndAnalysisKind(page) {
  await page.getByRole("button", { name: "Refresh projects" }).click();
  const project = page.getByRole("combobox", { name: "Project", exact: true });
  await project.selectOption(PROJECT_REF);
  const analysisKind = page.getByRole("combobox", { name: "Analysis kind", exact: true });
  await analysisKind.selectOption(ANALYSIS_KIND_REF);
}

async function loadProviderDirectory(page) {
  await page.getByRole("button", { name: "Refresh providers" }).click();
  await assertVisible(page.getByText(PROVIDER_REF, { exact: false }));
}

async function createAndOpenJob(page, { description, specification }) {
  const createPanel = page.getByRole("region", { name: "Create job" });
  const startNew = createPanel.getByRole("button", { name: "Start new submission" });
  if (await startNew.count() === 1) await startNew.click();
  await createPanel.getByLabel("Job description").fill(description);
  await createPanel.getByLabel("Analysis input").fill(specification);
  await createPanel.getByRole("button", { name: "Create job" }).click();
  const jobRef = await createPanel.locator('code[title^="job:"]').first().getAttribute("title");
  await refreshJobs(page);
  await openJob(page, jobRef);
  return jobRef;
}

async function openJob(page, jobRef) {
  await jobOption(page, jobRef).locator('input[name="selected-job"]').check();
  await assertVisible(page.getByRole("region", { name: "Selected Job details" }));
}

async function updateDescription(page, description) {
  const details = page.getByRole("region", { name: "Selected Job details" });
  await details.getByLabel("Human description").fill(description);
  await details.getByRole("button", { name: "Save description" }).click();
  await assertVisible(details.getByText("Description saved.", { exact: true }));
}

async function selectProvider(page, jobRef) {
  const panel = page.getByRole("region", { name: "Selected Analysis providers" });
  await runAndRequireSuccess(page, "GET", providerSelectionPath(jobRef), () =>
    panel.getByRole("button", { name: "Refresh provider selection" }).click()
  );
  await assertVisible(panel.getByText("No providers selected."));
  await panel.getByRole("button", { name: "Edit provider selection" }).click();
  await panel.getByRole("checkbox", { name: new RegExp(PROVIDER_REF) }).check();
  await panel.getByRole("button", { name: "Review changes" }).click();
  await panel.getByRole("button", { name: "Confirm changes" }).click();
  await assertCurrentProviderSelection(panel);
}

async function assertSelectedProvider(page, jobRef) {
  const panel = page.getByRole("region", { name: "Selected Analysis providers" });
  await runAndRequireSuccess(page, "GET", providerSelectionPath(jobRef), () =>
    panel.getByRole("button", { name: "Refresh provider selection" }).click()
  );
  await assertCurrentProviderSelection(panel);
}

async function assertCurrentProviderSelection(panel) {
  await assertVisible(panel.getByRole("region", { name: "Current provider selection" })
    .getByText(PROVIDER_REF, { exact: false }));
}

async function cancelJob(page, jobRef) {
  await page.getByRole("button", { name: "Cancel Job" }).click();
  await page.getByRole("button", { name: `Confirm cancellation for ${jobRef}` }).click();
  const attempt = page.getByRole("region", { name: "Cancellation attempt" });
  await assertVisible(attempt.getByText("Cancelled", { exact: true }));
}

async function deleteJob(page, jobRef) {
  await page.getByRole("button", { name: "Delete Job" }).click();
  await page.getByRole("button", { name: "Delete Job?" }).click();
  await assertCount(jobOption(page, jobRef), 0);
}

async function completeProviderExecution(page, providerRequests, jobRef) {
  const specificationBytes = Buffer.from(SUCCESSFUL_SPECIFICATION, "utf8");
  const jobs = await providerRequests.read(
    "/provider/v1/jobs",
    `analysis_kind_ref=${ANALYSIS_KIND_REF}` +
      "&has_provider_execution_attempt=false&limit=50"
  );
  assert.equal(jobs.schema_id, "nmr.provider.jobs.list.response.v1");
  assert.equal(jobs.analysis_kind_ref, ANALYSIS_KIND_REF);
  assert.equal(jobs.has_provider_execution_attempt, false);
  const discoveredJob = jobs.jobs.find((job) => job.job_ref === jobRef);
  assert.ok(discoveredJob, "The provider feed did not contain the selected Job.");
  assert.equal(discoveredJob.analysis_kind_ref, ANALYSIS_KIND_REF);
  assert.equal(discoveredJob.input_schema_id, "nmr.job.specification.text.v1");
  assert.equal(discoveredJob.input_byte_length, specificationBytes.byteLength);
  assert.equal(discoveredJob.input_fingerprint, sha256Fingerprint(specificationBytes));

  const input = await providerRequests.read(
    `/provider/v1/jobs/${jobRef}/input`,
    `analysis_kind_ref=${ANALYSIS_KIND_REF}`
  );
  assert.equal(input.schema_id, "nmr.provider.job_input.read.response.v1");
  assert.equal(input.job_ref, jobRef);
  assert.equal(input.input_schema_id, "nmr.job.specification.text.v1");
  assert.equal(input.input_byte_length, specificationBytes.byteLength);
  assert.equal(input.input_fingerprint, sha256Fingerprint(specificationBytes));
  assert.deepEqual(
    Buffer.from(input.canonical_input_base64, "base64"),
    specificationBytes
  );

  const started = await providerRequests.post(
    "/provider/v1/execution-attempts/start",
    {
      schema_id: "nmr.provider.execution_attempt_start_request.v1",
      job_ref: jobRef,
      provider_attempt_key: PROVIDER_ATTEMPT_KEY
    }
  );
  assert.equal(started.schema_id, "nmr.provider.execution_attempt_start_response.v1");
  assert.equal(started.job_ref, jobRef);
  assert.equal(started.provider_ref, PROVIDER_REF);
  assert.equal(started.analysis_kind_ref, ANALYSIS_KIND_REF);
  assert.equal(started.state, "in_progress");
  assert.equal(started.replayed, false);
  assert.match(
    started.execution_attempt_ref,
    /^execution_attempt:sha256:[0-9a-f]{64}$/u
  );

  const preparing = await reportProgress(providerRequests, started.execution_attempt_ref, {
    phase: "preparing",
    conditionCode: "fixture_preparing"
  });
  assert.equal(preparing.condition_code, "fixture_preparing");
  await refreshExecutionAttempts(page, jobRef);
  const visibleAttempt = executionAttemptItem(page, started.execution_attempt_ref);
  await assertVisible(visibleAttempt.getByText(PROVIDER_REF, { exact: true }));
  await assertVisible(visibleAttempt.getByText("⏳ In progress", { exact: true }));
  await assertVisible(visibleAttempt.getByText("fixture_preparing", { exact: true }));

  const running = await reportProgress(providerRequests, started.execution_attempt_ref, {
    phase: "running",
    conditionCode: null
  });
  assert.equal(running.condition_code, null);

  const resultBytes = Buffer.from(RESULT_TEXT, "utf8");
  const completed = await providerRequests.post(
    "/provider/v1/execution-attempts/complete",
    {
      schema_id: "nmr.provider.execution_attempt_complete_request.v1",
      execution_attempt_ref: started.execution_attempt_ref,
      result_schema_id: RESULT_SCHEMA_ID,
      canonical_result_base64: resultBytes.toString("base64")
    }
  );
  assert.equal(
    completed.schema_id,
    "nmr.provider.execution_attempt_complete_response.v1"
  );
  assert.equal(completed.execution_attempt_ref, started.execution_attempt_ref);
  assert.equal(completed.result_schema_id, RESULT_SCHEMA_ID);
  assert.equal(completed.result_byte_length, resultBytes.byteLength);
  assert.equal(completed.result_fingerprint, sha256Fingerprint(resultBytes));
  assert.equal(completed.replayed, false);
  assert.match(
    completed.analysis_result_ref,
    /^analysis_result:sha256:[0-9a-f]{64}$/u
  );
}

async function reportProgress(
  providerRequests,
  executionAttemptRef,
  { phase, conditionCode }
) {
  const response = await providerRequests.put(
    `/provider/v1/execution-attempts/${executionAttemptRef}/progress`,
    {
      schema_id: "nmr.provider.execution_attempt_progress_request.v1",
      phase,
      condition_code: conditionCode
    }
  );
  assert.equal(
    response.schema_id,
    "nmr.provider.execution_attempt_progress_response.v1"
  );
  assert.equal(response.execution_attempt_ref, executionAttemptRef);
  assert.equal(response.phase, phase);
  return response;
}

async function refreshExecutionAttempts(page, jobRef) {
  const refresh = page.getByRole("button", {
    name: "Refresh execution attempts"
  });
  await runAndRequireSuccess(
    page,
    "GET",
    `/v1/jobs/${jobRef}/execution-attempts`,
    () => refresh.click()
  );
  await assertEnabled(refresh);
}

async function refreshJobs(page) {
  const refresh = page.getByRole("button", { name: "Refresh jobs" });
  await runAndRequireSuccess(page, "GET", "/v1/jobs", () => refresh.click());
  await assertEnabled(refresh);
}

async function runAndRequireSuccess(page, method, path, action) {
  const responsePromise = page.waitForResponse((candidate) => {
    const url = new URL(candidate.url());
    return url.origin === EXPECTED_ORIGIN &&
      url.pathname === path &&
      candidate.request().method() === method;
  }, { timeout: 10_000 });
  await action();
  const response = await responsePromise;
  assert.equal(response.status(), 200, `${method} ${path} returned ${response.status()}.`);
}

function providerSelectionPath(jobRef) {
  return `/v1/jobs/${jobRef}/providers`;
}

function jobOption(page, jobRef) {
  return page.locator(`li:has(input[name="selected-job"][value="${jobRef}"])`);
}

function executionAttemptItem(page, executionAttemptRef) {
  return page.locator(`li:has(code[title="${executionAttemptRef}"])`);
}

async function publishProviderAdvertisement(providerRequests) {
  const response = await providerRequests.post("/provider/v1/hello", {
    schema_id: "nmr.provider.hello_request.v1",
    display_name: "Lifecycle fixture provider",
    description: "Deterministic provider used by the signed GUI lifecycle proof.",
    analysis_offerings: [{
      analysis_kind_ref: ANALYSIS_KIND_REF,
      description: "Deterministic molecular analysis fixture."
    }]
  });
  assert.equal(response.schema_id, "nmr.provider.hello_response.v1");
  assert.equal(response.provider_ref, PROVIDER_REF);
}

function sha256Fingerprint(bytes) {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

function certificateSpkiPin(certificateText) {
  const certificate = new X509Certificate(certificateText);
  const spki = certificate.publicKey.export({ type: "spki", format: "der" });
  return createHash("sha256").update(spki).digest("base64");
}

function requiredEnvironment(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

async function assertVisible(locator) {
  await locator.waitFor({ state: "visible", timeout: 10_000 });
}

async function assertEnabled(locator) {
  await waitForValue(() => locator.isEnabled(), true);
}

async function assertCount(locator, expected) {
  await waitForValue(() => locator.count(), expected);
}

async function waitForValue(read, expected) {
  const deadline = Date.now() + 10_000;
  let actual;
  do {
    actual = await read();
    if (actual === expected) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  } while (Date.now() < deadline);
  assert.equal(actual, expected);
}
