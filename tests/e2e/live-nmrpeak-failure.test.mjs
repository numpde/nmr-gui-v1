import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { chromium } from "playwright";

const GUI_ORIGIN = requiredHttpsOrigin("NMR_LIVE_GUI_ORIGIN");
const API_ORIGIN = requiredHttpsOrigin("NMR_LIVE_API_ORIGIN");
const CREDENTIAL_PATH = requiredEnvironment("NMR_LIVE_USER_CREDENTIAL");
const STATE_PATH = requiredEnvironment("NMR_LIVE_SMOKE_STATE");

test("deployed GUI renders NMRPeak public failures as literal text", { timeout: 60_000 }, async () => {
  const [credentialText, stateText] = await Promise.all([
    readFile(CREDENTIAL_PATH, "utf8"),
    readFile(STATE_PATH, "utf8")
  ]);
  const state = JSON.parse(stateText);
  assert.equal(state.schema_id, "nmrpeak.live_failure_propagation.state.v1");
  assert.equal(state.api_origin, new URL(API_ORIGIN).origin);
  assert.ok(Array.isArray(state.jobs) && state.jobs.length === 2);
  for (const job of state.jobs) {
    assert.ok(job.evidence, `Missing API evidence for ${job.lane}`);
  }

  const browser = await chromium.launch();
  try {
    const panel = await browser.newPage();
    panel.setDefaultTimeout(10_000);
    await panel.goto(new URL("/v1a", GUI_ORIGIN).href);
    await importPanelCredential(panel, credentialText);
    await verifyPanel(panel, state);

    const column = await browser.newPage();
    column.setDefaultTimeout(10_000);
    await column.goto(new URL("/v1b", GUI_ORIGIN).href);
    await verifyColumn(column, credentialText, state);
  } finally {
    await browser.close();
  }
});

async function verifyPanel(page, state) {
  await page.getByRole("button", { name: "Refresh projects" }).click();
  await drainAutomaticJobsRead(page, () =>
    page.getByRole("combobox", { name: "Project", exact: true }).selectOption(state.project_ref)
  );
  await successfulResponse(page, "GET", "/v1/jobs", () =>
    page.getByRole("button", { name: "Refresh jobs" }).click()
  );
  const attempts = page.getByRole("region", { name: "Execution attempts" });
  for (const job of state.jobs) {
    await successfulResponse(page, "GET", `/v1/jobs/${job.job_ref}/execution-attempts`, () =>
      page.locator(`input[name="selected-job"][value="${job.job_ref}"]`).check()
    );
    const response = await successfulResponse(
      page, "GET", `/v1/jobs/${job.job_ref}/execution-attempts`,
      () => attempts.getByRole("button", { name: "Refresh execution attempts" }).click()
    );
    verifyApiEvidence(response, state.provider_ref, job);
    const card = attempts.locator("li").filter({
      has: page.getByLabel(job.evidence.execution_attempt_ref, { exact: true })
    });
    await assertLiteralFailure(card, "dd.provider-failure-message", job.evidence);
  }
}

async function verifyColumn(page, credentialText, state) {
  await page.getByLabel("Use a credential", { exact: true }).fill(credentialText);
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByRole("button", { name: /^Show projects for / }).locator("..").click();
  await drainAutomaticJobsRead(page, () =>
    page.getByRole("button", { name: `Select Project ${state.project_ref}`, exact: true }).locator("..").click()
  );
  await successfulResponse(page, "GET", "/v1/jobs", () =>
    page.getByRole("button", { name: "Refresh jobs", exact: true }).click()
  );
  const attempts = page.getByRole("region", { name: "Attempts", exact: true });
  for (const job of state.jobs) {
    await successfulResponse(page, "GET", `/v1/jobs/${job.job_ref}/execution-attempts`, () =>
      page.getByRole("button", { name: `Select ${job.description}`, exact: true }).locator("..").click()
    );
    const response = await successfulResponse(
      page, "GET", `/v1/jobs/${job.job_ref}/execution-attempts`,
      () => attempts.getByRole("button", { name: "Refresh attempts", exact: true }).click()
    );
    verifyApiEvidence(response, state.provider_ref, job);
    const card = attempts.locator(".column-execution-attempt").filter({
      has: page.getByLabel(job.evidence.execution_attempt_ref, { exact: true })
    });
    await assertLiteralFailure(
      card, ".column-execution-attempt__failure .progressive-text__content", job.evidence
    );
  }
}

function verifyApiEvidence(response, providerRef, job) {
  assert.equal(response.job_ref, job.job_ref);
  assert.equal(response.next_cursor, null, "live Job must have one complete Attempt page");
  const attempt = response.attempts.find(item =>
    item.execution_attempt_ref === job.evidence.execution_attempt_ref
  );
  assert.equal(attempt?.provider_ref, providerRef);
  assert.equal(attempt?.state, "failed");
  assert.deepEqual(attempt?.provider_failure, {
    code: job.evidence.failure_code,
    message: job.evidence.failure_message
  });
}

async function assertLiteralFailure(card, selector, evidence) {
  await card.waitFor();
  await card.getByText(evidence.failure_code, { exact: true }).waitFor();
  const message = card.locator(selector);
  await message.waitFor();
  assert.equal(await message.textContent(), evidence.failure_message);
  assert.equal(await message.locator("img, script, svg, iframe").count(), 0);
}

async function drainAutomaticJobsRead(page, action) {
  const pending = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.origin === new URL(API_ORIGIN).origin &&
      url.pathname === "/v1/jobs" && response.request().method() === "GET";
  });
  await action();
  await pending;
}

async function importPanelCredential(page, credentialText) {
  await page.getByRole("textbox", { name: "Use a credential" }).fill(credentialText);
  await page.getByRole("button", { name: "Import typed JSON" }).click();
}

async function successfulResponse(page, method, path, action, status = 200) {
  const pending = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.origin === new URL(API_ORIGIN).origin && url.pathname === path &&
      response.request().method() === method;
  });
  await action();
  const response = await pending;
  assert.equal(response.status(), status, `${method} ${path} returned ${response.status()}`);
  try {
    return await response.json();
  } catch (error) {
    throw new Error(`Could not read ${method} ${path} response body`, { cause: error });
  }
}

function requiredEnvironment(name) {
  const value = process.env[name];
  if (value === undefined || value.length === 0) throw new Error(`${name} must be set`);
  return value;
}

function requiredHttpsOrigin(name) {
  const value = requiredEnvironment(name);
  const url = new URL(value);
  if (url.protocol !== "https:" || url.origin !== value || url.username || url.password) {
    throw new Error(`${name} must be an HTTPS origin without credentials, path, query, or fragment`);
  }
  return value;
}
