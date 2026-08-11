import assert from "node:assert/strict";
import {
  createHash,
  X509Certificate
} from "node:crypto";
import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import test from "node:test";

import { chromium } from "playwright";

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
const EXPECTED_ORIGIN = new URL(ORIGIN).origin;
const execFileAsync = promisify(execFile);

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
    await page.goto(ORIGIN);
    await publishProviderAdvertisement(page);
    await importCredential(page, userCredentialText);
    await selectProjectAndAnalysisKind(page);
    await loadProviderDirectory(page);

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
  await jobOption(page, jobRef).locator('input[name="selected-job"]').check();
  await assertVisible(page.getByRole("region", { name: "Selected Job details" }));
  return jobRef;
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

async function publishProviderAdvertisement(page) {
  const body = JSON.stringify({
    schema_id: "nmr.provider.hello_request.v1",
    display_name: "Lifecycle fixture provider",
    description: "Deterministic provider used by the signed GUI lifecycle proof.",
    analysis_offerings: [{
      analysis_kind_ref: ANALYSIS_KIND_REF,
      description: "Deterministic molecular analysis fixture."
    }]
  });
  const url = `${ORIGIN}/provider/v1/hello`;
  const bodyPath = "/tmp/nmr-provider-hello.json";
  await writeFile(bodyPath, body);
  const headers = await signedJsonHeaders(url, bodyPath);
  const response = await page.evaluate(async ({ requestUrl, requestHeaders, requestBody }) => {
    const result = await fetch(requestUrl, {
      method: "POST",
      headers: requestHeaders,
      body: requestBody
    });
    return { status: result.status, body: await result.text() };
  }, { requestUrl: url, requestHeaders: headers, requestBody: body });
  assert.equal(response.status, 200, response.body);
  assert.equal(JSON.parse(response.body).provider_ref, PROVIDER_REF);
}

async function signedJsonHeaders(urlText, bodyPath) {
  const url = new URL(urlText);
  const authority = url.port === "" || url.port === "443"
    ? url.hostname.toLowerCase()
    : `${url.hostname.toLowerCase()}:${url.port}`;
  const { stdout } = await execFileAsync(process.execPath, [
    SIGN_REQUEST_EXAMPLE_PATH,
    PROVIDER_CREDENTIAL_PATH,
    "POST",
    authority,
    url.pathname,
    url.search.slice(1),
    bodyPath
  ]);
  return Object.fromEntries(stdout.trim().split("\n").map((line) => {
    const separator = line.indexOf(": ");
    assert.notEqual(separator, -1, `Malformed signing-example header: ${line}`);
    return [line.slice(0, separator), line.slice(separator + 2)];
  }));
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
