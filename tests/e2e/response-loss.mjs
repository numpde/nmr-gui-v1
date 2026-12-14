import assert from "node:assert/strict";

export async function replaceSuccessResponse(page, url, method, expectedStatus, action, replacementStatus) {
  const session = await page.context().newCDPSession(page);
  let responseTimeout;
  let actionResult;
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
          if (replacementStatus === undefined) {
            await session.send("Fetch.failRequest", {
              requestId: event.requestId, errorReason: "Aborted"
            });
          } else {
            await session.send("Fetch.fulfillRequest", {
              requestId: event.requestId, responseCode: replacementStatus,
              responseHeaders: [{ name: "Content-Type", value: "text/plain" }, { name: "Retry-After", value: "1" }],
              body: Buffer.from("Service unavailable").toString("base64")
            });
          }
          resolve();
        } catch (error) {
          reject(error);
        }
      });
    });
    // Response-stage interception preserves Chromium's actual request, unlike
    // forwarding the transfer through Playwright's Node HTTP request client.
    // Decode any needed response content inside the action, before detaching.
    [, actionResult] = await Promise.all([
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
    throw new AggregateError(failures, "Response-loss proof and CDP cleanup both failed.");
  }
  return actionResult;
}
