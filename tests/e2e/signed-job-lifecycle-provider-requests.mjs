import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const REQUEST_BODY_PATH = "/tmp/nmr-signed-lifecycle-provider-request.json";

export function createSignedLifecycleProviderRequests({
  credentialPath,
  origin,
  page,
  signingExamplePath
}) {
  const expectedOrigin = new URL(origin).origin;

  async function send({ method, path, query = "", body }) {
    assert.match(path, /^\/provider\/v1\//u);
    const requestUrl = `${expectedOrigin}${path}${query === "" ? "" : `?${query}`}`;
    const serializedBody = body === undefined ? undefined : JSON.stringify(body);
    const bodyPath = serializedBody === undefined ? undefined : REQUEST_BODY_PATH;
    if (serializedBody !== undefined) {
      await writeFile(REQUEST_BODY_PATH, serializedBody, "utf8");
    }
    const headers = await signedHeaders({
      credentialPath,
      method,
      requestUrl,
      signingExamplePath,
      bodyPath
    });
    const response = await page.evaluate(
      async ({ url, requestMethod, requestHeaders, requestBody }) => {
        const result = await fetch(url, {
          method: requestMethod,
          headers: requestHeaders,
          ...(requestBody === undefined ? {} : { body: requestBody }),
          cache: "no-store",
          credentials: "omit",
          redirect: "error"
        });
        return { status: result.status, body: await result.text() };
      },
      {
        url: requestUrl,
        requestMethod: method,
        requestHeaders: headers,
        requestBody: serializedBody
      }
    );
    assert.equal(
      response.status,
      200,
      `${method} ${path} returned ${response.status}.`
    );
    return JSON.parse(response.body);
  }

  return Object.freeze({
    read: (path, query = "") => send({ method: "GET", path, query }),
    post: (path, body) => send({ method: "POST", path, body }),
    put: (path, body) => send({ method: "PUT", path, body })
  });
}

async function signedHeaders({
  credentialPath,
  method,
  requestUrl,
  signingExamplePath,
  bodyPath
}) {
  const url = new URL(requestUrl);
  const authority = url.port === "" || url.port === "443"
    ? url.hostname.toLowerCase()
    : `${url.hostname.toLowerCase()}:${url.port}`;
  const argumentsForSigner = [
    credentialPath,
    method,
    authority,
    url.pathname,
    url.search.slice(1)
  ];
  if (bodyPath !== undefined) argumentsForSigner.push(bodyPath);
  const { stdout } = await execFileAsync(process.execPath, [
    signingExamplePath,
    ...argumentsForSigner
  ]);
  return Object.fromEntries(stdout.trim().split("\n").map((line) => {
    const separator = line.indexOf(": ");
    assert.notEqual(
      separator,
      -1,
      "The signing example returned a malformed header."
    );
    return [line.slice(0, separator), line.slice(separator + 2)];
  }));
}
