import { seedRecentlySeenWelcome } from "./returning-visitor-fixture.mjs";
import { referenceCard } from "./reference-card.mjs";
import { assertReadableFeedback } from "./readable-feedback.mjs";
import { lookup } from "node:dns/promises";
import assert from "node:assert/strict";
import {
  createHash,
  X509Certificate
} from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { chromium } from "playwright";
import { replaceSuccessResponse } from "./response-loss.mjs";
import { createSignedLifecycleProviderRequests } from "./signed-job-lifecycle-provider-requests.mjs";
import { NMRPEAK_MODEL_REPORT_FAILURE } from "./nmrpeak-public-failure.mjs";
import { qualifyResultContent } from "./signed-result-content-proof.mjs";
import { qualifyResultHandoff } from "./signed-result-handoff-proof.mjs";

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
const MARKUP_FAILURE_MESSAGE =
  "Literal <img src=x onerror=alert(1)> and <script>window.fixtureRan=true</script> are display text.";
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
const OPERATION_TIMEOUT_MS = 10_000;

test("qualifies one signed Job lifecycle in the column workspace against the real API", {
  timeout: 120_000
}, async () => {
  const [userCredentialText, certificateText] = await Promise.all([
    readFile(USER_CREDENTIAL_PATH, "utf8"),
    readFile(TLS_CERTIFICATE_PATH, "utf8")
  ]);
  // The API's disposable setup fixes its origin to nmr.localhost. Chromium
  // resolves .localhost to loopback, so map it to this run's Docker gateway.
  // Keep the canonical hostname for TLS and signed-request authority checks.
  const browser = await chromium.launch({
    args: [`--host-resolver-rules=MAP nmr.localhost ${(await lookup("gateway")).address}`, `--ignore-certificate-errors-spki-list=${certificateSpkiPin(certificateText)}`]
  });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    await seedRecentlySeenWelcome(page);
    page.setDefaultTimeout(OPERATION_TIMEOUT_MS);
    page.setDefaultNavigationTimeout(OPERATION_TIMEOUT_MS);
    await qualifyInvitationActivation(browser, userCredentialText);
    const providerRequests = createSignedLifecycleProviderRequests({
      credentialPath: PROVIDER_CREDENTIAL_PATH,
      operationTimeoutMs: OPERATION_TIMEOUT_MS,
      origin: ORIGIN,
      page,
      signingExamplePath: SIGN_REQUEST_EXAMPLE_PATH
    });
    await page.goto(new URL("/v1b", ORIGIN).href);
    await publishProviderAdvertisement(providerRequests);
    await importCredential(page, userCredentialText);
    await selectProjectAndAnalysisKind(page);
    await loadProviderDirectory(page);

    const successfulJobRef = await createAndOpenJob(page, {
      description: "Signed lifecycle successful provider candidate",
      specification: SUCCESSFUL_SPECIFICATION,
      loseResponse: true
    });
    await selectProvider(page, successfulJobRef, true);
    await assertStateFact(jobOption(page, successfulJobRef), "Paused");
    await runAndRequireSuccess(page, "PUT", `/v1/jobs/${successfulJobRef}/state`, () =>
      page.getByRole("button", { name: "Resume Job", exact: true }).click()
    );
    await assertVisible(page.getByRole("button", { name: "Pause Job", exact: true }));
    await refreshJobs(page);
    await assertStateFact(jobOption(page, successfulJobRef), "Open");
    await qualifyLostStateUpdate(page, successfulJobRef);
    const completedExecution = await driveProviderExecutionToCompletion(
      page,
      providerRequests,
      successfulJobRef
    );
    await qualifyCompletedExecutionInGui(
      page,
      successfulJobRef,
      completedExecution
    );
    await qualifyResultHandoff({ browser, context, origin: ORIGIN, credentialText: userCredentialText,
      jobRef: successfulJobRef, execution: completedExecution,
      content: { text: RESULT_TEXT, schemaId: RESULT_SCHEMA_ID } });

    const failedScenarios = [
      {
        description: "Signed NMRPeak interpretation failure candidate",
        specification: "Source with a model-reported interpretation problem.",
        attemptKey: "signed-job-lifecycle-interpretation-failure",
        code: NMRPEAK_MODEL_REPORT_FAILURE.code,
        message: NMRPEAK_MODEL_REPORT_FAILURE.message
      },
      {
        description: "Signed provider diagnostic text rendering candidate",
        specification: "Source for a literal markup display check.",
        attemptKey: "signed-job-lifecycle-markup-failure",
        code: "fixture_diagnostic",
        message: MARKUP_FAILURE_MESSAGE
      }
    ];
    const failedExecutions = [];
    for (const scenario of failedScenarios) {
      const jobRef = await createAndOpenJob(page, scenario);
      await selectProvider(page, jobRef);
      await assertStateFact(jobOption(page, jobRef), "Paused");
      await runAndRequireSuccess(page, "PUT", `/v1/jobs/${jobRef}/state`, () =>
        page.getByRole("button", { name: "Resume Job", exact: true }).click()
      );
      await refreshJobs(page);
      await assertStateFact(jobOption(page, jobRef), "Open");
      const executionAttemptRef = await driveProviderExecutionToFailure(
        providerRequests, jobRef, scenario.attemptKey, scenario.code, scenario.message
      );
      await qualifyFailedExecutionInWorkspace(
        page, jobRef, executionAttemptRef, scenario.code, scenario.message
      );
      failedExecutions.push({ ...scenario, jobRef, executionAttemptRef });
    }
    const columnContext = await browser.newContext();
    const columnPage = await columnContext.newPage();
    await seedRecentlySeenWelcome(columnPage);
    try {
      await qualifyFailedExecutionsInColumn(
        columnPage, userCredentialText, failedExecutions
      );
    } finally {
      await columnContext.close();
    }

    const cancelledJobRef = await createAndOpenJob(page, {
      description: "Signed lifecycle cancellation candidate",
      specification: '{"fixture":"signed-job-lifecycle","candidate":"cancel"}'
    });
    await updateDescription(page, cancelledJobRef, UPDATED_DESCRIPTION);
    await selectProvider(page, cancelledJobRef);
    await cancelJob(page, cancelledJobRef);

    const uncertainCancellationRef = await createAndOpenJob(page, {
      description: "Signed lifecycle uncertain cancellation candidate",
      specification: '{"fixture":"signed-job-lifecycle","candidate":"uncertain-cancel"}'
    });
    await qualifyLostCancellation(page, uncertainCancellationRef);

    const deletedJobRef = await createAndOpenJob(page, {
      description: "Signed lifecycle deletion candidate",
      specification: '{"fixture":"signed-job-lifecycle","candidate":"delete"}'
    });
    await deleteJob(page, deletedJobRef);

    const uncertainDeletionRef = await createAndOpenJob(page, {
      description: "Signed lifecycle uncertain deletion candidate",
      specification: '{"fixture":"signed-job-lifecycle","candidate":"uncertain-delete"}'
    });
    await qualifyLostDeletion(page, uncertainDeletionRef);

    await refreshJobs(page);
    const successfulJob = jobOption(page, successfulJobRef);
    await assertVisible(successfulJob);
    await assertStateFact(successfulJob, "Open");
    const cancelledJob = jobOption(page, cancelledJobRef);
    await assertVisible(cancelledJob);
    await assertVisible(cancelledJob.getByText(UPDATED_DESCRIPTION, { exact: true }));
    await assertStateFact(cancelledJob, "Cancelled");
    await assertCount(jobOption(page, deletedJobRef), 0);
    await openJob(page, cancelledJobRef);
    await assertSelectedProvider(page);
    console.log("Signed lifecycle references:", JSON.stringify({
      successfulJobRef,
      failedExecutionAttemptRefs: failedExecutions.map(
        ({ executionAttemptRef }) => executionAttemptRef
      ),
      cancelledJobRef,
      deletedJobRef,
      executionAttemptRef: completedExecution.executionAttemptRef,
      analysisResultRef: completedExecution.analysisResultRef
    }));
  } finally {
    await browser.close();
  }
});

async function qualifyInvitationActivation(browser, credentialText) {
  const context = await browser.newContext();
  const token = (await readFile(requiredEnvironment("NMR_SIGNED_JOB_LIFECYCLE_INVITATION"), "utf8")).trim();
  const page = await context.newPage();
  page.setDefaultTimeout(OPERATION_TIMEOUT_MS);
  let requests = 0;
  page.on("request", request => {
    if (new URL(request.url()).pathname.startsWith("/invite/")) requests++;
  });
  try {
    await page.goto(`${ORIGIN}/#invite=${token}`, { waitUntil: "networkidle" });
    await page.getByRole("dialog", { name: "Welcome" }).getByRole("button", { name: "Continue" }).click();
    const card = page.getByRole("article", { name: "Pending invitation" });
    await card.waitFor();
    assert.equal(new URL(page.url()).hash, "");
    assert.equal(requests, 0);
    const [response] = await Promise.all([
      page.waitForResponse(response =>
        new URL(response.url()).pathname.startsWith("/invite/") && response.request().method() === "POST"
      ),
      card.getByRole("button", { name: "Activate", exact: true }).click()
    ]);
    assert.equal(response.status(), 200);
    const request = response.request();
    assert.ok(!request.postData());
    for (const name of ["authorization", "signature", "signature-input", "cookie", "referer"]) {
      assert.ok(!request.headers()[name], `${name} must be absent or empty on unsigned invitation acceptance`);
    }
    const documentText = await response.text();
    assert.equal(documentText === credentialText, true, "Invitation must return the canonical credential issued by this API fixture");
    const document = JSON.parse(documentText);
    assert.equal(document.schema_id, "nmr.user.private_signing_credential.v2");
    await card.waitFor({ state: "detached" });
    await page.getByText(document.principal_ref, { exact: true }).first().waitFor();
    await page.reload({ waitUntil: "networkidle" });
    await page.getByText(document.principal_ref, { exact: true }).first().waitFor();
    assert.equal(requests, 1);
  } catch (error) {
    if (error instanceof Error) {
      error.message = error.message.replaceAll(token, "[redacted invitation]");
      if (error.stack) error.stack = error.stack.replaceAll(token, "[redacted invitation]");
      // Playwright also exposes navigation URLs through its enumerable call log.
      if (Array.isArray(error.log)) error.log = error.log.map(line => line.replaceAll(token, "[redacted invitation]"));
    }
    throw error;
  } finally { await context.close(); }
}

async function qualifyLostStateUpdate(page, jobRef) {
  const path = `/v1/jobs/${jobRef}/state`;
  const selected = page.getByRole("region", { name: "Job details", exact: true });
  const recovery = selected.getByRole("region", { name: "Job admission state", exact: true });
  let putCount = 0;
  const count = request => {
    if (request.method() === "PUT" && request.url() === `${EXPECTED_ORIGIN}${path}`) putCount += 1;
  };
  page.on("request", count);
  try {
    await replaceSuccessResponse(page, `${EXPECTED_ORIGIN}${path}`, "PUT", 200,
      () => selected.getByRole("button", { name: "Pause Job", exact: true }).click());
    await assertVisible(recovery.getByRole("alert"));
    assert.equal(await recovery.getByRole("alert").innerText(),
      "The job state may already have changed. Refresh this job before changing its state again.");
    assert.equal(await selected.getByRole("button", { name: "Pause Job", exact: true }).isEnabled(), false);
    await assertVisible(recovery.getByRole("button", { name: "Forget unresolved Job state change", exact: true }));
    console.log("Lost Job-state response screen:", await recovery.innerText());
    await runAndRequireSuccess(page, "GET", `/v1/jobs/${jobRef}`, () =>
      recovery.getByRole("button", { name: "Refresh Job", exact: true }).click());
    await assertVisible(selected.getByRole("button", { name: "Resume Job", exact: true }));
    await assertCount(recovery.getByRole("alert"), 0);
    await refreshJobs(page);
    await assertStateFact(jobOption(page, jobRef), "Paused");
    assert.equal(putCount, 1, "Recovering a lost state response must not replay PUT.");
    await runAndRequireSuccess(page, "PUT", path, () =>
      selected.getByRole("button", { name: "Resume Job", exact: true }).click());
    await assertVisible(selected.getByRole("button", { name: "Pause Job", exact: true }));
    await refreshJobs(page);
    await assertStateFact(jobOption(page, jobRef), "Open");
    assert.equal(putCount, 2, "Only a deliberate action may send the next state PUT.");
  } finally { page.off("request", count); }
}

async function importCredential(page, credentialText) {
  await page.getByLabel("Use a credential", { exact: true }).fill(credentialText);
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await assertVisible(page.getByRole("button", { name: /^Show projects for / }));
}

async function selectProjectAndAnalysisKind(page) {
  await page.getByRole("button", { name: /^Show projects for / }).locator("..").click();
  await page.getByRole("button", { name: `Select Project ${PROJECT_REF}`, exact: true }).locator("..").click();
  await referenceCard(page.getByRole("region", { name: "Analyses", exact: true }), ANALYSIS_KIND_REF)
    .getByRole("button", { name: /^Select / }).press("Enter");
}

async function loadProviderDirectory(page) {
  await page.getByRole("button", { name: "Refresh providers", exact: true }).click();
  await assertVisible(referenceCard(page.getByRole("region", { name: "Providers", exact: true }), PROVIDER_REF));
}

async function createAndOpenJob(page, { description, specification, loseResponse = false }) {
  await page.getByRole("region", { name: "Jobs", exact: true }).getByRole("button", { name: "Add job", exact: true }).click();
  const createPanel = page.getByRole("region", { name: "Job details", exact: true });
  await createPanel.getByLabel("New Job description").fill(description);
  await createPanel.getByRole("textbox", { name: "Analysis input", exact: true }).fill(specification);
  let receipt;
  if (loseResponse) {
    receipt = await qualifyLostJobCreate(page, createPanel, description, specification);
    await qualifyCreatedJobReadFailure(page, createPanel, receipt.job_ref);
  } else {
    const [response] = await Promise.all([
      page.waitForResponse(response => response.request().method() === "POST" && response.url() === `${EXPECTED_ORIGIN}/v1/jobs`),
      createPanel.getByRole("button", { name: "Create job", exact: true }).click()
    ]);
    assert.equal(response.status(), 201);
    receipt = await response.json();
  }
  await page.locator('button[aria-busy="true"]').first().waitFor({ state: "detached" });
  await refreshJobs(page);
  await openJob(page, receipt.job_ref);
  return receipt.job_ref;
}

async function qualifyCreatedJobReadFailure(page, panel, jobRef) {
  const failure = panel.getByRole("alert");
  await assertVisible(failure);
  assert.match(await failure.innerText(), /^Could not load the created Job’s details\./);
  await assertCount(panel.getByRole("button", { name: "Retry same submission", exact: true }), 0);
  let creates = 0;
  const count = request => {
    if (request.method() === "POST" && request.url() === `${EXPECTED_ORIGIN}/v1/jobs`) creates += 1;
  };
  page.on("request", count);
  try {
    await runAndRequireSuccess(page, "GET", `/v1/jobs/${jobRef}`, () =>
      panel.getByRole("button", { name: "Refresh job details", exact: true }).click());
    await failure.waitFor({ state: "detached" });
    await assertVisible(referenceCard(panel, jobRef));
    await page.locator('button[aria-busy="true"]').first().waitFor({ state: "detached" });
    assert.equal(creates, 0, "Recovering a supplementary read must never resubmit creation.");
  } finally { page.off("request", count); }
}

async function qualifyLostJobCreate(page, panel, description, specification) {
  const url = `${EXPECTED_ORIGIN}/v1/jobs`;
  const submissions = [];
  const capture = request => {
    if (request.method() === "POST" && request.url() === url) submissions.push(request.postData());
  };
  page.on("request", capture);
  try {
    await replaceSuccessResponse(page, url, "POST", 201,
      () => panel.getByRole("button", { name: "Create job", exact: true }).click());
    await assertVisible(page.getByRole("region", { name: "Notifications", exact: true }).getByText(`Job submission in Project ${PROJECT_REF}: The API may have received the submission, but the connection failed before a response was received. The Job may have been created. Retry the same submission.`, { exact: true }));
    assert.equal(await panel.getByLabel("New Job description").inputValue(), description);
    assert.equal(await panel.getByRole("textbox", { name: "Analysis input", exact: true }).inputValue(), specification);
    assert.equal(submissions.length, 1, "Creation must not be automatically replayed after response loss.");
    const original = JSON.parse(submissions[0]);
    await assertVisible(panel.getByLabel(original.operation_ref, { exact: true }));
    console.log("Lost Job-create screen:", await panel.innerText());
    let response;
    // Lose the automatic details read after the explicit creation retry. Install
    // this interceptor after the POST-loss interceptor has released its session.
    await replaceSuccessResponse(page, `${EXPECTED_ORIGIN}/v1/jobs/*`, "GET", 200, async () => {
      [response] = await Promise.all([
        page.waitForResponse(response => response.request().method() === "POST" && response.url() === url),
        panel.getByRole("button", { name: "Retry same submission", exact: true }).click()
      ]);
    });
    assert.equal(response.status(), 200);
    const receipt = await response.json();
    assert.equal(receipt.replayed, true);
    assert.equal(receipt.operation_ref, original.operation_ref);
    assert.deepEqual(submissions, [submissions[0], submissions[0]], "Replay must preserve the exact serialized request.");
    await assertVisible(jobOption(page, receipt.job_ref));
    return receipt;
  } finally { page.off("request", capture); }
}

async function openJob(page, jobRef) {
  await jobOption(page, jobRef).getByRole("button", { name: /^Select / }).locator("..").click();
  const details = page.getByRole("region", { name: "Job details" });
  await assertVisible(referenceCard(details, jobRef));
  await assertVisible(details.getByRole("region", { name: "Analysis input", exact: true }));
}

async function updateDescription(page, jobRef, description) {
  const details = page.getByRole("region", { name: "Job details" });
  const input = details.getByLabel("Job description");
  const save = details.getByRole("button", { name: "Save description", exact: true });
  const firstDescription = `${description} (first update)`;
  const url = `${EXPECTED_ORIGIN}/v1/jobs/${jobRef}`;
  let patchCount = 0;
  const count = request => {
    if (request.method() === "PATCH" && request.url() === url) patchCount += 1;
  };
  page.on("request", count);
  try {
    await input.fill(firstDescription);
    await replaceSuccessResponse(page, url, "PATCH", 200, () => save.click());
    await assertVisible(details.getByRole("button", { name: "Pause recovery", exact: true }));
    assert.equal(await input.inputValue(), firstDescription);
    assert.equal(await save.isDisabled(), true);
    console.log("Description recovery screen:", await details.locator("#column-job-description-status").innerText());
    await refreshJobs(page);
    await details.getByRole("button", { name: "Pause recovery", exact: true }).waitFor({ state: "detached" });
    await assertVisible(jobOption(page, jobRef).getByText(firstDescription, { exact: true }));
    assert.equal(await input.inputValue(), firstDescription);
    await assertCount(details.getByRole("button", { name: "Pause recovery", exact: true }), 0);
    assert.equal(patchCount, 1, "Description reconciliation must read back without replaying PATCH.");
    await input.fill(description);
    await runAndRequireSuccess(page, "PATCH", `/v1/jobs/${jobRef}`, () => save.click());
    await assertVisible(page.getByRole("region", { name: "Notifications", exact: true }).getByText(`Job ${jobRef}: Description saved.`, { exact: true }));
    assert.equal(patchCount, 2, "Only a deliberate save may send the next description PATCH.");
  } finally { page.off("request", count); }
}

async function selectProvider(page, jobRef, loseResponse = false) {
  const panel = page.getByRole("region", { name: "Job providers", exact: true });
  await panel.getByRole("button", { name: "Edit provider selection", exact: true }).waitFor();
  await assertVisible(panel.getByText("No providers selected.", { exact: true }));
  await panel.getByRole("button", { name: "Edit provider selection", exact: true }).click();
  await referenceCard(page.getByRole("region", { name: "Providers", exact: true }), PROVIDER_REF)
    .getByRole("checkbox").check();
  if (loseResponse) await qualifyLostProviderSelection(page, panel, jobRef);
  else await panel.getByRole("button", { name: "Save provider selection", exact: true }).click();
  await assertCurrentProviderSelection(panel);
}

async function qualifyLostProviderSelection(page, panel, jobRef) {
  const path = providerSelectionPath(jobRef);
  const recovery = page.getByRole("region", { name: "Job details", exact: true }).getByRole("article")
    .filter({ has: page.getByRole("button", { name: "Provider recovery", exact: true }) });
  let putCount = 0;
  const count = request => {
    if (request.method() === "PUT" && request.url() === `${EXPECTED_ORIGIN}${path}`) putCount += 1;
  };
  page.on("request", count);
  try {
    await replaceSuccessResponse(page, `${EXPECTED_ORIGIN}${path}`, "PUT", 200,
      () => panel.getByRole("button", { name: "Save provider selection", exact: true }).click());
    await assertReadableFeedback(recovery.getByRole("alert"));
    await assertCount(panel.getByRole("button", { name: "Save provider selection", exact: true }), 0);
    await assertCount(panel.getByRole("button", { name: "Edit provider selection", exact: true }), 0);
    await runAndRequireSuccess(page, "GET", path, () =>
      panel.getByRole("button", { name: "Load provider selection", exact: true }).click());
    await assertCurrentProviderSelection(panel);
    await assertCount(recovery, 0);
    await assertReadableFeedback(panel.getByRole("status"));
    assert.match(await panel.getByRole("status").innerText(), /\b(?:unknown|unconfirmed|do not know|cannot confirm)\b/i);
    await assertEnabled(panel.getByRole("button", { name: "Edit provider selection", exact: true }));
    assert.equal(putCount, 1, "Provider reconciliation must read back without replaying PUT.");
  } finally { page.off("request", count); }
}

async function assertSelectedProvider(page) {
  await assertCurrentProviderSelection(page.getByRole("region", { name: "Job providers", exact: true }));
}

async function assertCurrentProviderSelection(panel) {
  await assertVisible(panel.getByRole("list", { name: "Selected providers", exact: true })
    .locator(`li[title="${PROVIDER_REF}"]`));
}

async function cancelJob(page, jobRef) {
  await page.getByRole("button", { name: "Cancel Job" }).click();
  await runAndRequireSuccess(page, "PUT", `/v1/jobs/${jobRef}/cancellation`, () =>
    page.getByRole("button", { name: "Confirm Job cancellation" }).click());
  await refreshJobs(page);
  await assertStateFact(jobOption(page, jobRef), "Cancelled");
}

async function qualifyLostCancellation(page, jobRef) {
  const url = `${EXPECTED_ORIGIN}/v1/jobs/${jobRef}/cancellation`;
  const requests = [];
  const count = request => { if (request.method() === "PUT" && request.url().endsWith("/cancellation")) requests.push(request.url()); };
  page.on("request", count);
  try {
    await page.getByRole("button", { name: "Cancel Job", exact: true }).click();
    await replaceSuccessResponse(page, url, "PUT", 200, () =>
      page.getByRole("button", { name: "Confirm Job cancellation", exact: true }).click());
    const recovery = page.locator(".column-job-cancellation");
    await assertVisible(recovery.getByText(/may already be cancelled/i));
    await assertVisible(recovery.getByRole("button", { name: "Retry same cancellation", exact: true }));
    console.log("Lost cancellation response screen:", await recovery.innerText());
    assert.deepEqual(requests, [url]);
    await refreshJobs(page);
    await assertStateFact(jobOption(page, jobRef), "Cancelled");
    await assertVisible(recovery.getByText(/This job is now cancelled\./));
    console.log("Observed cancellation recovery screen:", await recovery.innerText());
    await recovery.getByRole("button", { name: "Clear saved cancellation attempt", exact: true }).click();
    await assertCount(recovery.getByRole("button", { name: "Retry same cancellation", exact: true }), 0);
    await assertStateFact(jobOption(page, jobRef), "Cancelled");
    assert.deepEqual(requests, [url], "Reading and accepting observed cancellation must not repeat the PUT.");
  } finally { page.off("request", count); }
}

async function deleteJob(page, jobRef) {
  await assertCount(page.getByRole("button", { name: "Delete Job", exact: true }), 0);
  await cancelJob(page, jobRef);
  await page.getByRole("button", { name: "Delete Job" }).click();
  await page.getByRole("button", { name: "Delete Job?" }).click();
  await assertCount(jobOption(page, jobRef), 0);
}

async function qualifyLostDeletion(page, jobRef) {
  await assertCount(page.getByRole("button", { name: "Delete Job", exact: true }), 0);
  await cancelJob(page, jobRef);
  const url = `${EXPECTED_ORIGIN}/v1/jobs/${jobRef}`;
  const requests = [];
  const count = request => { if (request.method() === "DELETE") requests.push(request.url()); };
  page.on("request", count);
  try {
    await page.getByRole("button", { name: "Delete Job", exact: true }).click();
    await replaceSuccessResponse(page, url, "DELETE", 204, () =>
      page.getByRole("button", { name: "Delete Job?", exact: true }).click());
    const recovery = page.locator(".column-job-deletion");
    await assertVisible(recovery.getByRole("alert"));
    await assertVisible(recovery.getByRole("button", { name: "Retry same deletion", exact: true }));
    assert.match(await recovery.innerText(), /A rejected retry does not tell us whether the earlier deletion succeeded/);
    assert.deepEqual(requests, [url]);
    const [response] = await Promise.all([
      page.waitForResponse(response => response.url() === url && response.request().method() === "DELETE"),
      recovery.getByRole("button", { name: "Retry same deletion", exact: true }).click()
    ]);
    assert.equal(response.status(), 403);
    assert.match(response.headers()["content-type"], /application\/problem\+json/);
    const problem = await response.json();
    assert.equal(problem.code, "authorization_denied");
    await assertVisible(recovery.getByText(/The earlier deletion remains unconfirmed\./));
    assert.ok((await recovery.innerText()).includes(problem.detail), "Retained recovery must disclose the verified retry refusal cause.");
    await assertCount(recovery.getByText("Job deleted.", { exact: true }), 0);
    console.log("Job deletion refused-retry screen:", await recovery.innerText());
    assert.deepEqual(requests, [url, url]);
    await recovery.getByRole("button", { name: "Dismiss deletion recovery", exact: true }).click();
    await assertCount(recovery.getByRole("button", { name: "Retry same deletion", exact: true }), 0);
    await refreshJobs(page);
    await assertCount(jobOption(page, jobRef), 0);
    assert.deepEqual(requests, [url, url], "Dismissing recovery and reading the list must not repeat deletion.");
  } finally { page.off("request", count); }
}

async function driveProviderExecutionToFailure(
  providerRequests, jobRef, providerAttemptKey, failureCode, failureMessage
) {
  const started = await providerRequests.post(
    "/provider/v1/execution-attempts/start",
    {
      schema_id: "nmr.provider.execution_attempt_start_request.v1",
      job_ref: jobRef,
      provider_attempt_key: providerAttemptKey
    }
  );
  assert.equal(started.schema_id, "nmr.provider.execution_attempt_start_response.v1");
  assert.equal(started.job_ref, jobRef);
  assert.equal(started.provider_ref, PROVIDER_REF);
  assert.equal(started.state, "in_progress");
  assert.equal(started.replayed, false);
  await reportProgress(providerRequests, started.execution_attempt_ref, {
    phase: "preparing", conditionCode: null
  });
  const failed = await providerRequests.post(
    "/provider/v1/execution-attempts/fail",
    {
      schema_id: "nmr.provider.execution_attempt_fail_request.v1",
      execution_attempt_ref: started.execution_attempt_ref,
      failure_code: failureCode,
      failure_message: failureMessage
    }
  );
  assert.equal(failed.schema_id, "nmr.provider.execution_attempt_fail_response.v1");
  assert.equal(failed.execution_attempt_ref, started.execution_attempt_ref);
  assert.equal(failed.failure_code, failureCode);
  assert.equal(failed.failure_message, failureMessage);
  assert.equal(failed.replayed, false);
  return started.execution_attempt_ref;
}

async function qualifyFailedExecutionInWorkspace(
  page, jobRef, executionAttemptRef, expectedCode, expectedMessage
) {
  const response = await refreshExecutionAttempts(page, jobRef);
  const list = await response.json();
  assert.equal(list.schema_id, "nmr.job.execution_attempt.list.response.v1");
  assert.equal(list.job_ref, jobRef);
  const stored = list.attempts.find(
    attempt => attempt.execution_attempt_ref === executionAttemptRef
  );
  assert.ok(stored, "The authorized public Attempt list omitted the signed failure.");
  assert.equal(stored.state, "failed");
  assert.equal(stored.provider_ref, PROVIDER_REF);
  assert.deepEqual(stored.provider_failure, {
    code: expectedCode, message: expectedMessage
  });

  const attempt = executionAttemptItem(page, executionAttemptRef);
  await assertStateFact(attempt, "Failed");
  await assertVisible(attempt.getByText(expectedCode, { exact: true }));
  const displayed = attempt.locator(".column-execution-attempt__failure .progressive-text__content");
  await assertVisible(displayed);
  await assertLiteralFailureText(displayed, expectedMessage);
}

async function qualifyFailedExecutionsInColumn(
  page, credentialText, executions
) {
  page.setDefaultTimeout(OPERATION_TIMEOUT_MS);
  page.setDefaultNavigationTimeout(OPERATION_TIMEOUT_MS);
  await page.goto(new URL("/v1b", ORIGIN).href);
  await page.getByLabel("Use a credential", { exact: true }).fill(credentialText);
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByRole("button", { name: /^Show projects for / }).locator("..").click();
  await page.getByRole("button", {
    name: `Select Project ${PROJECT_REF}`, exact: true
  }).locator("..").click();
  await runAndRequireSuccess(page, "GET", "/v1/jobs", () =>
    page.getByRole("button", { name: "Refresh jobs", exact: true }).click()
  );
  const attemptsColumn = page.getByRole("region", { name: "Attempts", exact: true });
  for (const execution of executions) {
    await page.getByRole("button", {
      name: `Select ${execution.description}`, exact: true
    }).locator("..").click();
    const response = await runAndRequireSuccess(
      page, "GET", `/v1/jobs/${execution.jobRef}/execution-attempts`, () =>
        attemptsColumn.getByRole("button", { name: "Refresh attempts", exact: true }).click()
    );
    const listed = await response.json();
    const stored = listed.attempts.find(
      attempt => attempt.execution_attempt_ref === execution.executionAttemptRef
    );
    assert.deepEqual(stored?.provider_failure, {
      code: execution.code, message: execution.message
    });
    const card = referenceCard(attemptsColumn, execution.executionAttemptRef);
    await assertVisible(card);
    await assertVisible(card.getByText(execution.code, { exact: true }));
    await assertLiteralFailureText(
      card.locator(".column-execution-attempt__failure .progressive-text__content"),
      execution.message
    );
  }
}

async function assertLiteralFailureText(locator, expectedMessage) {
  await assertVisible(locator);
  assert.equal(await locator.textContent(), expectedMessage);
  assert.equal(
    await locator.locator("img, script, svg, iframe").count(), 0,
    "Provider failure text must not create markup nodes."
  );
}

async function driveProviderExecutionToCompletion(
  page,
  providerRequests,
  jobRef
) {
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
  assert.ok(
    Buffer.from(input.canonical_input_base64, "base64").equals(specificationBytes),
    "Provider input bytes differ from the GUI submission."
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
  await assertStateFact(visibleAttempt, "In progress");
  await assertVisible(visibleAttempt.getByText("fixture_preparing", { exact: true }));

  const running = await reportProgress(providerRequests, started.execution_attempt_ref, {
    phase: "running",
    conditionCode: null
  });
  assert.equal(running.condition_code, null);

  const resultBytes = Buffer.from(RESULT_TEXT, "utf8");
  const resultFingerprint = sha256Fingerprint(resultBytes);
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
  assert.equal(completed.result_fingerprint, resultFingerprint);
  assert.equal(completed.replayed, false);
  assert.match(
    completed.analysis_result_ref,
    /^analysis_result:sha256:[0-9a-f]{64}$/u
  );
  return {
    executionAttemptRef: started.execution_attempt_ref,
    analysisResultRef: completed.analysis_result_ref,
    resultBytes,
    resultByteLength: resultBytes.byteLength,
    resultFingerprint
  };
}

async function qualifyCompletedExecutionInGui(page, jobRef, execution) {
  await refreshExecutionAttempts(page, jobRef);
  const attempt = executionAttemptItem(page, execution.executionAttemptRef);
  await assertStateFact(attempt, "Succeeded");
  await assertVisible(attempt.getByText(PROVIDER_REF, { exact: true }));
  await assertCount(attempt.getByText("fixture_preparing", { exact: true }), 0);

  await refreshAnalysisResults(page, jobRef);
  const result = analysisResultItem(page, execution.analysisResultRef);
  await assertVisible(result.getByText(PROVIDER_REF, { exact: true }));
  await assertVisible(result.getByText(RESULT_SCHEMA_ID, { exact: true }));
  await assertVisible(result.getByText(`${execution.resultByteLength} bytes`, {
    exact: true
  }));
  await result.getByRole("button", { name: "Additional Result details", exact: true }).click();
  await assertVisible(result.getByLabel(execution.executionAttemptRef, {
    exact: true
  }));
  await assertVisible(result.getByLabel(execution.resultFingerprint, {
    exact: true
  }));

  const resultPath = `/v1/jobs/${jobRef}/analysis-results/${execution.analysisResultRef}`;
  let viewer;
  try {
    const [response] = await Promise.all([
      page.context().waitForEvent("response", {
        predicate: response => response.url() === `${EXPECTED_ORIGIN}${resultPath}` && response.request().method() === "GET"
      }),
      page.waitForEvent("popup").then(opened => { viewer = opened; }),
      result.getByRole("link", { name: `Open Result ${execution.analysisResultRef}`, exact: true }).click()
    ]);
    assert.equal(response.status(), 200);
    await qualifyResultContent(viewer, execution, { text: RESULT_TEXT, schemaId: RESULT_SCHEMA_ID });
  } finally { if (viewer) await viewer.close(); }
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
    name: "Refresh attempts"
  });
  await waitForValue(() => refresh.getAttribute("aria-busy"), "false");
  if (await refresh.getAttribute("aria-pressed") === "true") await refresh.press("Enter");
  const response = await runAndRequireSuccess(
    page, "GET", `/v1/jobs/${jobRef}/execution-attempts`, () => refresh.press("Enter")
  );
  await assertEnabled(refresh);
  return response;
}

async function refreshAnalysisResults(page, jobRef) {
  const refresh = page.getByRole("button", { name: "Refresh results" });
  await waitForValue(() => refresh.getAttribute("aria-busy"), "false");
  if (await refresh.getAttribute("aria-pressed") === "true") await refresh.press("Enter");
  await runAndRequireSuccess(
    page, "GET", `/v1/jobs/${jobRef}/analysis-results`, () => refresh.press("Enter")
  );
  await assertEnabled(refresh);
}

async function refreshJobs(page) {
  const refresh = page.getByRole("button", { name: "Refresh jobs" });
  await waitForValue(() => refresh.getAttribute("aria-busy"), "false");
  if (await refresh.getAttribute("aria-pressed") === "true") await refresh.press("Enter");
  await runAndRequireSuccess(page, "GET", "/v1/jobs", () => refresh.press("Enter"));
  await assertEnabled(refresh);
}

async function runAndRequireSuccess(page, method, path, action) {
  const [response] = await Promise.all([
    page.waitForResponse((candidate) => {
      const url = new URL(candidate.url());
      return url.origin === EXPECTED_ORIGIN &&
        url.pathname === path &&
        candidate.request().method() === method;
    }, { timeout: OPERATION_TIMEOUT_MS }),
    Promise.resolve().then(action)
  ]);
  assert.equal(response.status(), 200, `${method} ${path} returned ${response.status()}.`);
  return response;
}

function providerSelectionPath(jobRef) {
  return `/v1/jobs/${jobRef}/providers`;
}

function jobOption(page, jobRef) {
  return referenceCard(page.getByRole("region", { name: "Jobs", exact: true }), jobRef);
}

function executionAttemptItem(page, executionAttemptRef) {
  return referenceCard(page.getByRole("region", { name: "Attempts", exact: true }), executionAttemptRef);
}

function analysisResultItem(page, analysisResultRef) {
  return referenceCard(page.getByRole("region", { name: "Results", exact: true }), analysisResultRef);
}

async function assertStateFact(item, expectedState) {
  if (await item.getAttribute("data-execution-attempt-state") !== null) {
    await assertVisible(item.getByText(expectedState, { exact: true }));
  } else {
    await assertVisible(item.getByLabel(expectedState, { exact: true }));
  }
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
  await locator.waitFor({ state: "visible", timeout: OPERATION_TIMEOUT_MS });
}

async function assertEnabled(locator) {
  await waitForValue(() => locator.isEnabled(), true);
}

async function assertCount(locator, expected) {
  await waitForValue(() => locator.count(), expected);
}

async function waitForValue(read, expected) {
  const deadline = Date.now() + OPERATION_TIMEOUT_MS;
  let actual;
  do {
    actual = await read();
    if (actual === expected) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  } while (Date.now() < deadline);
  assert.equal(actual, expected);
}
