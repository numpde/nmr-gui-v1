import assert from "node:assert/strict";
import { createHash, X509Certificate } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium } from "playwright";
import { build } from "vite";

test("browser publishes, recovers and attaches bytes against the real Upload store", {
  timeout: 90_000
}, async (t) => {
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
    await page.getByLabel("Upload proof file", { exact: true }).setInputFiles({
      name: "upload-proof.bin", mimeType: "application/octet-stream", buffer: bytes
    });
    await page.getByLabel("Credential JSON", { exact: true }).fill(credentialText);
    await page.getByRole("button", { name: "Import", exact: true }).click();
    await page.getByRole("button", { name: /^Show projects for / }).locator("..").click();
    await page.getByRole("button", { name: "Select Project project:user-demo", exact: true }).waitFor();
    await page.getByRole("button", { name: "Select Project project:user-demo", exact: true }).locator("..").click();
    const uploadsColumn = page.getByRole("region", { name: "Uploads", exact: true });
    const guiUploadRefs = [];
    for (const losePublication of [false, true]) {
      await uploadsColumn.getByLabel("File to upload", { exact: true }).setInputFiles({
        name: "gui-upload-proof.bin", mimeType: "application/octet-stream", buffer: bytes
      });
      await uploadsColumn.getByLabel("Upload description", { exact: true }).fill(
        losePublication ? "GUI lost publication response" : "GUI byte proof"
      );
      const submit = () => uploadsColumn.getByRole("button", { name: "Upload file", exact: true }).click();
      const [response] = await Promise.all([
        page.waitForResponse((response) => response.request().method() === "POST" && response.url() === `${origin}/v1/uploads`),
        (async () => {
          if (losePublication) {
            await loseSuccessResponse(page, `${origin}/upload/v1/uploads/*/bytes`, "PUT", 201, submit);
            await uploadsColumn.getByRole("button", { name: "Check finalization", exact: true }).click();
          } else {
            await submit();
          }
        })()
      ]);
      assert.equal(response.status(), 201);
      const receipt = await response.json();
      guiUploadRefs.push(receipt.upload_ref);
      await uploadsColumn.getByText("Upload finalized.", { exact: true }).waitFor();
      assert.equal(await uploadsColumn.getByRole("button", { name: "Upload file", exact: true }).isDisabled(), true);
      const metadata = await page.evaluate((ref) => window.uploadProof.readMetadata(ref), receipt.upload_ref);
      assert.equal(metadata.content_hash, contentHash);
      assert.equal(metadata.byte_length, bytes.length);
      const downloaded = await page.evaluate((ref) => window.uploadProof.download(ref), receipt.upload_ref);
      assert.deepEqual(downloaded, { byteLength: bytes.length, contentHash, bytesEqual: true });
    }
    t.diagnostic("Production Uploads column published and recovered exact bytes in the real store.");

    const jobRef = await page.evaluate(() => window.uploadProof.createJob());
    await page.getByRole("button", { name: "Refresh jobs", exact: true }).click();
    await page.getByRole("button", { name: "Select Browser Upload attachment proof", exact: true }).locator("..").click();
    await uploadsColumn.getByRole("button", { name: "Read Job attachments", exact: true }).click();
    await uploadsColumn.getByText("0 attached Uploads.", { exact: true }).waitFor();
    await uploadsColumn.getByRole("button", { name: `Attach ${guiUploadRefs[0]} to Job`, exact: true }).click();
    await uploadsColumn.getByRole("button", { name: `Detach ${guiUploadRefs[0]} from Job`, exact: true }).waitFor();
    let replacementCount = 0;
    const countReplacements = (request) => {
      if (request.method() === "PUT" && request.url() === `${origin}/v1/jobs/${jobRef}/uploads`) replacementCount += 1;
    };
    page.on("request", countReplacements);
    try {
      await loseSuccessResponse(page, `${origin}/v1/jobs/${jobRef}/uploads`, "PUT", 200,
        () => uploadsColumn.getByRole("button", { name: `Attach ${guiUploadRefs[1]} to Job`, exact: true }).click());
      await uploadsColumn.getByRole("button", { name: "Forget attachment recovery", exact: true }).waitFor();
      await uploadsColumn.getByRole("button", { name: "Read Job attachments", exact: true }).click();
      await uploadsColumn.getByText("2 attached Uploads.", { exact: true }).waitFor();
      for (const ref of guiUploadRefs) {
        await uploadsColumn.getByRole("button", { name: `Detach ${ref} from Job`, exact: true }).waitFor();
      }
      assert.equal(await uploadsColumn.getByRole("button", { name: "Forget attachment recovery", exact: true }).count(), 0);
      const guiAttachments = await page.evaluate((ref) => window.uploadProof.readAttachments(ref), jobRef);
      assert.deepEqual(guiAttachments.upload_refs.slice().sort(), guiUploadRefs.slice().sort());
      assert.equal(replacementCount, 1, "Attachment recovery must read back without replaying PUT.");
    } finally {
      page.off("request", countReplacements);
    }
    t.diagnostic("Production attachment controls preserved the complete set and recovered lost PUT success by readback.");

    const first = await page.evaluate(() => window.uploadProof.reserve("Browser byte proof"));
    assert.equal(first.byteLength, bytes.length);
    assert.equal(await page.evaluate(() => window.uploadProof.publish()), 201);
    await verifyFinalBytes(page, first.uploadRef, bytes.length, contentHash);
    const attached = await page.evaluate(({ jobRef, uploadRef }) =>
      window.uploadProof.attach(jobRef, [uploadRef]), { jobRef, uploadRef: first.uploadRef });
    assert.deepEqual(attached.upload_refs, [first.uploadRef]);
    const initialSet = await page.evaluate((ref) => window.uploadProof.readAttachments(ref), jobRef);
    assert.deepEqual(initialSet.upload_refs, [first.uploadRef]);
    t.diagnostic("Selected File published, finalized, downloaded unchanged, and attached.");

    const second = await page.evaluate(() => window.uploadProof.reserve("Lost publish response"));
    const uploadUrl = `${origin}/upload/v1/uploads/${second.uploadRef}/bytes`;
    await loseSuccessResponse(page, uploadUrl, "PUT", 201,
      () => assert.rejects(() => page.evaluate(() => window.uploadProof.publish()), /TypeError: Failed to fetch/u));
    await verifyFinalBytes(page, second.uploadRef, bytes.length, contentHash);
    t.diagnostic("Lost publish success recovered by finalizing the same Upload.");

    const uploadRefs = [first.uploadRef, second.uploadRef].sort();
    await loseSuccessResponse(page, `${origin}/v1/jobs/${jobRef}/uploads`, "PUT", 200,
      () => assert.rejects(() => page.evaluate(({ jobRef, uploadRefs }) =>
        window.uploadProof.attach(jobRef, uploadRefs), { jobRef, uploadRefs }), /TypeError: Failed to fetch/u));
    const readback = await page.evaluate((ref) => window.uploadProof.readAttachments(ref), jobRef);
    assert.deepEqual(readback.upload_refs, uploadRefs);
    t.diagnostic("Lost attachment success recovered by reading the complete set.");
    console.log("Upload proof facts:", JSON.stringify({
      jobRef, uploadRefs, guiUploadRefs, byteLength: bytes.length, contentHash
    }));
  } finally {
    await browser.close();
  }
});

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

async function verifyFinalBytes(page, uploadRef, byteLength, contentHash) {
  const finalized = await page.evaluate(() => window.uploadProof.finalize());
  assert.deepEqual(finalized, { uploadRef, byteLength, contentHash, replayed: false });
  const replay = await page.evaluate(() => window.uploadProof.finalize());
  assert.deepEqual(replay, { uploadRef, byteLength, contentHash, replayed: true });
  const downloaded = await page.evaluate(() => window.uploadProof.download());
  assert.deepEqual(downloaded, { byteLength, contentHash, bytesEqual: true });
}

async function loseSuccessResponse(page, url, method, expectedStatus, action) {
  const session = await page.context().newCDPSession(page);
  let responseTimeout;
  const failures = [];
  try {
    await session.send("Fetch.enable", {
      patterns: [{ urlPattern: url, requestStage: "Response" }]
    });
    const intercepted = new Promise((resolve, reject) => {
      responseTimeout = setTimeout(() => reject(new Error(
        "No server response reached the response-loss interceptor within 10 seconds."
      )), 10_000);
      session.once("Fetch.requestPaused", async (event) => {
        try {
          assert.equal(event.request.method, method);
          assert.equal(event.responseStatusCode, expectedStatus,
            "Response loss must follow a real successful server effect.");
          await session.send("Fetch.failRequest", {
            requestId: event.requestId, errorReason: "Aborted"
          });
          resolve();
        } catch (error) {
          reject(error);
        }
      });
    });
    // Response-stage interception preserves Chromium's actual request, unlike
    // forwarding the transfer through Playwright's Node HTTP request client.
    await Promise.all([
      intercepted,
      action()
    ]);
  } catch (error) {
    failures.push(error);
  } finally {
    clearTimeout(responseTimeout);
    try {
      await session.detach();
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length === 1) throw failures[0];
  if (failures.length > 1) {
    throw new AggregateError(failures, "Upload response-loss proof and CDP cleanup both failed.");
  }
}

function requiredEnvironment(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required for the Upload browser proof.`);
  return value;
}
