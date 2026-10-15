import assert from "node:assert/strict";
import { createHash, X509Certificate } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import test from "node:test";

import { chromium } from "playwright";
import {
  NMRPEAK_CANDIDATE_ISSUE_FAILURE,
  NMRPEAK_MODEL_REPORT_FAILURE,
  NMRPEAK_REPORT_MARKUP
} from "./nmrpeak-public-failure.mjs";
import { createSignedLifecycleProviderRequests } from "./signed-job-lifecycle-provider-requests.mjs";

const ORIGIN = requiredEnvironment("NMR_SIGNED_JOB_LIFECYCLE_ORIGIN");
const USER_CREDENTIAL_PATH = requiredEnvironment("NMR_SIGNED_JOB_LIFECYCLE_USER_CREDENTIAL");
const PROVIDER_CREDENTIAL_PATH = requiredEnvironment("NMR_SIGNED_JOB_LIFECYCLE_PROVIDER_CREDENTIAL");
const TLS_CERTIFICATE_PATH = requiredEnvironment("NMR_SIGNED_JOB_LIFECYCLE_TLS_CERTIFICATE");
const SIGN_REQUEST_EXAMPLE_PATH = requiredEnvironment("NMR_SIGNED_JOB_LIFECYCLE_SIGN_REQUEST_EXAMPLE");
const STATE_PATH = requiredEnvironment("NMR_SIGNED_NMRPEAK_SMOKE_STATE");
const RESULT_PATH = requiredEnvironment("NMR_SIGNED_NMRPEAK_SMOKE_RESULT");
const PHASE = requiredEnvironment("NMR_SIGNED_NMRPEAK_SMOKE_PHASE");
const PROJECT_REF = "project:user-demo";
const PROVIDER_REF = "provider:dev";
const REPORT_MARKUP = NMRPEAK_REPORT_MARKUP;
const ANALYSIS_KIND_REFS = Object.freeze({
  hf: "mol_from_1h_peaks",
  chf: "mol_from_1h_13c_formula"
});
const SCENARIOS = [
  {
    lane: "hf",
    kind: "report",
    analysisKindRef: ANALYSIS_KIND_REFS.hf,
    description: "Signed NMRPeak HF model-report failure smoke",
    credentialMarker: "API_KEY=sk-test-nmrpeak-hf-source-marker",
    source: "Synthetic proton peaks whose interpretation is reported as problematic. " +
      "API_KEY=sk-test-nmrpeak-hf-source-marker"
  },
  {
    lane: "chf",
    kind: "report",
    analysisKindRef: ANALYSIS_KIND_REFS.chf,
    description: "Signed NMRPeak CHF model-report failure smoke",
    credentialMarker: "API_KEY=sk-test-nmrpeak-chf-source-marker",
    source: "Synthetic proton and carbon peaks with a formula whose interpretation is reported as problematic. " +
      "API_KEY=sk-test-nmrpeak-chf-source-marker"
  },
  {
    lane: "hf",
    kind: "candidate",
    analysisKindRef: ANALYSIS_KIND_REFS.hf,
    description: "Signed NMRPeak HF candidate-construction failure smoke",
    credentialMarker: "API_KEY=sk-test-nmrpeak-hf-candidate-marker",
    sourceLiteral: "xy",
    source: "Synthetic proton peaks with unsupported multiplicity xy. " +
      "API_KEY=sk-test-nmrpeak-hf-candidate-marker"
  },
  {
    lane: "chf",
    kind: "candidate",
    analysisKindRef: ANALYSIS_KIND_REFS.chf,
    description: "Signed NMRPeak CHF candidate-construction failure smoke",
    credentialMarker: "API_KEY=sk-test-nmrpeak-chf-candidate-marker",
    sourceLiteral: "xy",
    source: "Synthetic proton and carbon peaks with formula and unsupported multiplicity xy. " +
      "API_KEY=sk-test-nmrpeak-chf-candidate-marker"
  }
];

if (PHASE !== "setup" && PHASE !== "verify") {
  throw new Error("NMRPeak smoke phase must be setup or verify.");
}

test(`signed NMRPeak provider failure ${PHASE}`, { timeout: 60_000 }, async () => {
  const [credentialText, certificateText] = await Promise.all([
    readFile(USER_CREDENTIAL_PATH, "utf8"),
    readFile(TLS_CERTIFICATE_PATH, "utf8")
  ]);
  const certificate = new X509Certificate(certificateText);
  const pin = createHash("sha256").update(certificate.publicKey.export({
    type: "spki", format: "der"
  })).digest("base64");
  const browser = await chromium.launch({
    args: [`--ignore-certificate-errors-spki-list=${pin}`]
  });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(new URL("/v1a", ORIGIN).href);
    await importCredential(page, credentialText);
    if (PHASE === "setup") {
      await setup(page);
    } else {
      const state = JSON.parse(await readFile(STATE_PATH, "utf8"));
      const result = JSON.parse(await readFile(RESULT_PATH, "utf8"));
      assert.equal(state.jobs.length, SCENARIOS.length);
      assert.equal(result.attempts.length, SCENARIOS.length);
      const cases = state.jobs.map(job => {
        const attempt = result.attempts.find(item => item.job_ref === job.job_ref);
        assert.ok(attempt, `Missing NMRPeak ${job.lane} result`);
        assert.equal(attempt.lane, job.lane);
        assert.equal(attempt.kind, job.kind);
        assert.equal(attempt.failure_code, expectedFailure(job).code);
        assert.equal(attempt.failure_message, expectedFailure(job).message);
        assertDiagnosticTransparency(attempt.failure_message, job);
        assert.match(attempt.terminal_body_sha256, /^sha256:[0-9a-f]{64}$/u);
        assert.equal(attempt.replayed, true);
        return { ...job, ...attempt };
      });
      await verifyPanel(page, cases);
      const columnPage = await browser.newPage();
      try {
        columnPage.setDefaultTimeout(10_000);
        await verifyColumn(columnPage, credentialText, cases);
      } finally {
        await columnPage.close();
      }
      console.log("NMRPeak signed failure references:", JSON.stringify(cases.map(item => ({
        lane: item.lane,
        kind: item.kind,
        job_ref: item.job_ref,
        execution_attempt_ref: item.execution_attempt_ref,
        terminal_body_sha256: item.terminal_body_sha256
      }))));
    }
  } finally {
    await browser.close();
  }
});

async function setup(page) {
  const providerRequests = createSignedLifecycleProviderRequests({
    credentialPath: PROVIDER_CREDENTIAL_PATH,
    operationTimeoutMs: 10_000,
    origin: ORIGIN,
    page,
    signingExamplePath: SIGN_REQUEST_EXAMPLE_PATH
  });
  const hello = await providerRequests.post("/provider/v1/hello", {
    schema_id: "nmr.provider.hello_request.v1",
    display_name: "NMRPeak smoke provider",
    description: "Disposable provider identity for a signed failure smoke.",
    analysis_offerings: Object.entries(ANALYSIS_KIND_REFS).map(([lane, analysisKindRef]) => ({
      analysis_kind_ref: analysisKindRef,
      description: `Synthetic ${lane.toUpperCase()} preparation failure.`
    }))
  });
  assert.equal(hello.provider_ref, PROVIDER_REF);

  await page.getByRole("button", { name: "Refresh projects" }).click();
  await page.getByRole("combobox", { name: "Project", exact: true }).selectOption(PROJECT_REF);
  await page.getByRole("combobox", { name: "Analysis kind", exact: true })
    .selectOption(SCENARIOS[0].analysisKindRef);
  await page.getByRole("button", { name: "Refresh providers" }).click();
  await page.getByText(PROVIDER_REF, { exact: false }).first().waitFor();
  const create = page.getByRole("region", { name: "Create job" });
  const jobs = [];
  for (const scenario of SCENARIOS) {
    await page.getByRole("combobox", { name: "Analysis kind", exact: true })
      .selectOption(scenario.analysisKindRef);
    const startNew = create.getByRole("button", { name: "Start new submission" });
    if (await startNew.count()) await startNew.click();
    await create.getByLabel("New Job description").fill(scenario.description);
    await create.getByLabel("Analysis input").fill(scenario.source);
    const receipt = await successfulResponse(page, "POST", "/v1/jobs", () =>
      create.getByRole("button", { name: "Create job" }).click(), 201
    );
    assert.equal(receipt.schema_id, "nmr.job.create.response.v1");
    assert.equal(receipt.analysis_kind_ref, scenario.analysisKindRef);
    const jobRef = receipt.job_ref;
    await successfulResponse(page, "GET", `/v1/jobs/${jobRef}`, () =>
      create.getByRole("button", { name: "Open created Job" }).click()
    );
    await page.getByRole("button", { name: "Refresh jobs" }).click();
    const option = page.locator(`input[name="selected-job"][value="${jobRef}"]`);
    await option.waitFor();
    await option.check();
    const providers = page.getByRole("region", { name: "Selected Analysis providers" });
    await successfulResponse(page, "GET", `/v1/jobs/${jobRef}/providers`, () =>
      providers.getByRole("button", { name: "Refresh provider selection" }).click()
    );
    await providers.getByRole("button", { name: "Edit provider selection" }).click();
    await providers.getByRole("checkbox", { name: new RegExp(PROVIDER_REF) }).check();
    await providers.getByRole("button", { name: "Review changes" }).click();
    await successfulResponse(page, "PUT", `/v1/jobs/${jobRef}/providers`, () =>
      providers.getByRole("button", { name: "Confirm changes" }).click()
    );
    const reopened = await successfulResponse(page, "PUT", `/v1/jobs/${jobRef}/state`, () =>
      page.getByRole("button", { name: "Reopen Job", exact: true }).click()
    );
    assert.equal(reopened.job.state, "open");
    jobs.push({
      lane: scenario.lane,
      kind: scenario.kind,
      analysis_kind_ref: scenario.analysisKindRef,
      job_ref: jobRef,
      created_at: receipt.created_at,
      source: scenario.source,
      credential_marker: scenario.credentialMarker,
      report_markup: REPORT_MARKUP,
      source_literal: scenario.sourceLiteral ?? null,
      description: scenario.description
    });
  }
  await writeFile(STATE_PATH, JSON.stringify({ jobs }) + "\n", { mode: 0o644 });
}

async function verifyPanel(page, cases) {
  await page.getByRole("button", { name: "Refresh projects" }).click();
  await drainAutomaticJobsRead(page, () =>
    page.getByRole("combobox", { name: "Project", exact: true }).selectOption(PROJECT_REF)
  );
  await successfulResponse(page, "GET", "/v1/jobs", () =>
    page.getByRole("button", { name: "Refresh jobs" }).click()
  );
  const attempts = page.getByRole("region", { name: "Execution attempts" });
  for (const state of cases) {
    await page.locator(`input[name="selected-job"][value="${state.job_ref}"]`).check();
    const list = await successfulResponse(page, "GET", `/v1/jobs/${state.job_ref}/execution-attempts`, () =>
      attempts.getByRole("button", { name: "Refresh execution attempts" }).click()
    );
    assert.equal(list.schema_id, "nmr.job.execution_attempt.list.response.v1");
    assert.equal(list.job_ref, state.job_ref);
    assertDiagnosticTransparency(JSON.stringify(list), state);
    const attempt = list.attempts.find(item => item.execution_attempt_ref === state.execution_attempt_ref);
    assert.equal(attempt?.state, "failed", `Missing failed ${state.lane} Attempt`);
    assert.deepEqual(attempt?.provider_failure, expectedFailure(state));
    const card = attempts.locator("li").filter({
      has: page.getByLabel(state.execution_attempt_ref, { exact: true })
    });
    await card.waitFor();
    await card.getByText(expectedFailure(state).code, { exact: true }).waitFor();
    await assertLiteralText(card.locator("dd.provider-failure-message"), expectedFailure(state).message);
    assertDiagnosticTransparency(await card.locator("dd.provider-failure-message").textContent(), state);
  }
}

async function verifyColumn(page, credentialText, cases) {
  await page.goto(new URL("/v1b", ORIGIN).href);
  await page.getByLabel("Use a credential", { exact: true }).fill(credentialText);
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByRole("button", { name: /^Show projects for / }).locator("..").click();
  await drainAutomaticJobsRead(page, () =>
    page.getByRole("button", { name: `Select Project ${PROJECT_REF}`, exact: true })
      .locator("..").click()
  );
  await successfulResponse(page, "GET", "/v1/jobs", () =>
    page.getByRole("button", { name: "Refresh jobs", exact: true }).click()
  );
  const attempts = page.getByRole("region", { name: "Attempts", exact: true });
  for (const state of cases) {
    await page.getByRole("button", { name: `Select ${state.description}`, exact: true })
      .locator("..").click();
    const list = await successfulResponse(page, "GET", `/v1/jobs/${state.job_ref}/execution-attempts`, () =>
      attempts.getByRole("button", { name: "Refresh attempts", exact: true }).click()
    );
    assert.equal(list.job_ref, state.job_ref);
    assertDiagnosticTransparency(JSON.stringify(list), state);
    const attempt = list.attempts.find(item => item.execution_attempt_ref === state.execution_attempt_ref);
    assert.equal(attempt?.state, "failed", `Missing failed ${state.lane} Attempt`);
    assert.deepEqual(attempt?.provider_failure, expectedFailure(state));
    const card = attempts.locator(".column-execution-attempt").filter({
      has: page.getByLabel(state.execution_attempt_ref, { exact: true })
    });
    await card.waitFor();
    await card.getByText(expectedFailure(state).code, { exact: true }).waitFor();
    await assertLiteralText(
      card.locator(".column-execution-attempt__failure .progressive-text__content"),
      expectedFailure(state).message
    );
    assertDiagnosticTransparency(
      await card.locator(".column-execution-attempt__failure .progressive-text__content").textContent(),
      state
    );
  }
}

async function assertLiteralText(locator, expected) {
  await locator.waitFor();
  assert.equal(await locator.textContent(), expected);
  assert.equal(await locator.locator("img, script, svg, iframe").count(), 0);
}

function expectedFailure(state) {
  if (state.kind === "report") return NMRPEAK_MODEL_REPORT_FAILURE;
  if (state.kind === "candidate") return NMRPEAK_CANDIDATE_ISSUE_FAILURE;
  throw new Error(`Unknown NMRPeak smoke failure kind: ${state.kind}`);
}

function assertDiagnosticTransparency(text, state) {
  assert.equal(text.includes(state.credential_marker), false,
    `${state.lane} failure disclosed the source credential marker`);
  const evidence = state.kind === "report" ? state.report_markup : state.source_literal;
  assert.equal(text.includes(evidence), true,
    `${state.lane} ${state.kind} failure omitted its useful diagnostic evidence`);
}

async function drainAutomaticJobsRead(page, action) {
  // Project selection launches an automatic Jobs read. Drain that response
  // before the manual refresh so its transient 503 cannot be mistaken for
  // the refresh response in either workspace.
  const automaticJobs = page.waitForResponse(response =>
    response.request().method() === "GET" &&
    response.url().split("?")[0] === `${new URL(ORIGIN).origin}/v1/jobs`
  );
  await action();
  const response = await automaticJobs;
  if (response.status() !== 200) {
    console.log(`Automatic Jobs read returned ${response.status()}; checking explicit refresh.`);
  }
}

async function importCredential(page, credentialText) {
  await page.getByRole("textbox", { name: "Use a credential", exact: true }).fill(credentialText);
  await page.getByRole("button", { name: "Import typed JSON" }).click();
  await page.getByText(/Credential ready/).waitFor();
}

async function successfulResponse(page, method, path, action, status = 200) {
  const url = `${new URL(ORIGIN).origin}${path}`;
  const pending = page.waitForResponse(response =>
    response.request().method() === method &&
    response.url().split("?")[0] === url
  );
  await action();
  const response = await pending;
  assert.equal(response.status(), status, `${method} ${path} returned ${response.status()}`);
  return response.json();
}

function requiredEnvironment(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required.`);
  return value;
}
