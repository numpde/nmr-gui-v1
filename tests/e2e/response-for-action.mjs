import assert from "node:assert/strict";

/** Ignore responses to requests already in flight when the action begins. */
export async function responseForAction(page, matchesRequest, action, timeout) {
  const [request] = await Promise.all([
    page.waitForRequest(matchesRequest, { timeout }),
    Promise.resolve().then(action)
  ]);
  const response = await request.response();
  assert.ok(response, `${request.method()} ${request.url()} did not receive a response.`);
  assert.equal(await response.finished(), null,
    `${request.method()} ${request.url()} did not complete.`);
  return response;
}
