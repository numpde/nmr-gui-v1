import { lookup } from "node:dns/promises";
import assert from "node:assert/strict";
import { X509Certificate, createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium } from "playwright";

const origin = process.env.NMR_SIGNED_JOB_LIFECYCLE_ORIGIN;
const casesPath = process.env.NMR_SIGNED_JOB_LIFECYCLE_INVITATION;
const certificatePath = process.env.NMR_SIGNED_JOB_LIFECYCLE_TLS_CERTIFICATE;

async function projectsFor(page, principal) {
  const response = page.waitForResponse(r => new URL(r.url()).pathname === "/v1/projects" && r.request().method() === "GET");
  await page.getByRole("button", { name: `Show projects for ${principal}`, exact: true }).press("Enter");
  const received = await response;
  assert.equal(received.status(), 200);
  assert.ok(received.request().headers()["signature-input"], "Project discovery must use the accepted credential");
  return (await received.json()).projects.map(project => project.project_ref);
}

test("native Project invitations provision the selected destination and revoked invitations grant nothing", { timeout: 90_000 }, async () => {
  assert.ok(origin && casesPath && certificatePath, "The maintained invitation lifecycle must provide its origin, cases and certificate");
  const cases = JSON.parse(await readFile(casesPath, "utf8"));
  assert.deepEqual(cases.map(scenario => scenario.name).sort(), ["create", "join", "revoked"],
    "This qualification requires exactly one create, join and server-revoked invitation case");
  const certificate = new X509Certificate(await readFile(certificatePath));
  const pin = createHash("sha256").update(certificate.publicKey.export({ format: "der", type: "spki" })).digest("base64");
  // The API's disposable setup fixes its origin to nmr.localhost. Chromium
  // resolves .localhost to loopback, so map it to this run's Docker gateway.
  // Keep the canonical hostname for TLS and signed-request authority checks.
  const browser = await chromium.launch({ args: [`--host-resolver-rules=MAP nmr.localhost ${(await lookup("gateway")).address}`, `--ignore-certificate-errors-spki-list=${pin}`] });
  try {
    for (const scenario of cases) {
      const context = await browser.newContext();
      try {
        const page = await context.newPage();
        page.setDefaultTimeout(10_000);
        let accepts = 0;
        page.on("request", request => {
          if (new URL(request.url()).pathname.startsWith("/invite/") && request.method() === "POST") accepts++;
        });
        await page.goto(`${origin}/#invite=${scenario.token}`, { waitUntil: "networkidle" });
        await page.getByRole("dialog", { name: "Welcome" }).getByRole("button", { name: "Continue" }).click();
        const card = page.getByRole("article", { name: "Pending invitation" });
        await card.waitFor();
        assert.ok(new URL(page.url()).hash === "", "The invitation fragment must be removed from the address bar");
        assert.equal(accepts, 0, "Opening the invitation must not accept it");
        const acceptance = page.waitForResponse(r => new URL(r.url()).pathname.startsWith("/invite/") && r.request().method() === "POST");
        await card.getByRole("button", { name: "Activate", exact: true }).click();
        const response = await acceptance;
        assert.equal(response.status(), scenario.name === "revoked" ? 404 : 200);
        assert.equal(accepts, 1);
        assert.ok(!response.request().postData());
        for (const header of ["authorization", "signature", "signature-input", "cookie", "referer"]) {
          assert.ok(!response.request().headers()[header], `${header} must be absent or empty during unsigned acceptance`);
        }
        if (scenario.name === "revoked") {
          await card.getByRole("alert").waitFor();
          assert.match(await card.getByRole("alert").innerText(), /HTTP 404/);
          assert.equal(await page.getByRole("button", { name: `Show projects for ${scenario.principal}`, exact: true }).count(), 0);
          await card.getByRole("button", { name: "Dismiss invitation" }).click();
          await page.reload({ waitUntil: "networkidle" });
          assert.equal(await page.getByRole("button", { name: `Show projects for ${scenario.principal}`, exact: true }).count(), 0);
        } else {
          await card.waitFor({ state: "detached" });
          assert.deepEqual(await projectsFor(page, scenario.principal), [scenario.project]);
          const project = page.getByRole("button", { name: `Select Project ${scenario.project}`, exact: true });
          await project.press("Enter");
          assert.equal(await project.getAttribute("aria-pressed"), "true");
          await page.reload({ waitUntil: "networkidle" });
          assert.deepEqual(await projectsFor(page, scenario.principal), [scenario.project]);
        }
        console.log(`Native invitation ${scenario.name}: expected API outcome and GUI Project discovery verified`);
      } catch (error) {
        if (error instanceof Error) {
          error.message = error.message.replaceAll(scenario.token, "[redacted invitation]");
          if (typeof error.stack === "string") error.stack = error.stack.replaceAll(scenario.token, "[redacted invitation]");
        }
        throw error;
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
});
