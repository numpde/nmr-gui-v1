import {
  clientSigningDocumentFitsByteLimit,
  importClientSigningJson
} from "../../app/src/auth/client-signing-credential";
import {
  buildRfc9421SigningMaterial,
  signRfc9421SigningMaterial
} from "../../app/src/auth/rfc9421-signing";

// This fixture exercises the GUI signer without publishing a test entrypoint
// in the production app. Credentials and transfer bearers stay in this page.
export async function createUploadProof(credentialText) {
  if (!clientSigningDocumentFitsByteLimit(credentialText)) {
    throw new Error("Upload proof credential exceeds the GUI import limit.");
  }
  const credential = await importClientSigningJson(credentialText);
  const picker = document.createElement("input");
  picker.type = "file";
  picker.setAttribute("aria-label", "Upload proof file");
  document.body.append(picker);
  const projectRef = "project:user-demo";
  let upload;

  async function request(method, path, body, expectedStatus = 200) {
    const serializedBody = body === undefined ? undefined : JSON.stringify(body);
    const material = await buildRfc9421SigningMaterial({
      method,
      url: new URL(path, location.origin).href,
      credentialId: credential.credentialId,
      body: serializedBody,
      contentType: body === undefined ? undefined : "application/json"
    });
    const signed = await signRfc9421SigningMaterial(credential, material);
    const response = await fetch(signed.url, {
      ...fetchOptions(),
      method: signed.method,
      headers: signed.headers,
      body: signed.body
    });
    requireStatus(response, expectedStatus, `${method} ${path}`);
    return response.json();
  }

  async function reserve(description) {
    const file = picker.files[0];
    if (!file || file.size === 0) throw new Error("Select a nonempty proof file.");
    const receipt = await request("POST", "/v1/uploads", {
      operation_ref: `upload-proof:${crypto.randomUUID()}`,
      project_ref: projectRef,
      byte_length: file.size,
      description
    }, 201);
    upload = { ref: receipt.upload_ref, file };
    return { uploadRef: upload.ref, byteLength: receipt.byte_length };
  }

  async function publish() {
    const grant = await request("POST", `/v1/uploads/${upload.ref}/publish-capability`);
    requireTransferGrant(grant.upload_url, grant.method, "PUT", upload.ref);
    if (grant.expected_byte_length !== upload.file.size) {
      throw new Error("Publish grant byte length differs from the selected file.");
    }
    // File supplies the length to Chromium. No multipart conversion or
    // script-authored Content-Length may stand in for browser transmission.
    const response = await fetch(grant.upload_url, {
      ...fetchOptions(),
      method: grant.method,
      headers: {
        Authorization: `Bearer ${grant.capability}`,
        "Content-Type": "application/octet-stream"
      },
      body: upload.file
    });
    requireStatus(response, 201, "Publish Upload bytes");
    return response.status;
  }

  async function finalize() {
    const receipt = await request("POST", `/v1/uploads/${upload.ref}/finalize`);
    return {
      uploadRef: receipt.upload_ref,
      byteLength: receipt.byte_length,
      contentHash: receipt.content_hash,
      replayed: receipt.replayed
    };
  }

  async function download(ref = upload.ref) {
    const grant = await request("POST", `/v1/uploads/${ref}/read-capability`);
    requireTransferGrant(grant.download_url, grant.method, "GET", ref);
    const response = await fetch(grant.download_url, {
      ...fetchOptions(),
      method: grant.method,
      headers: { Authorization: `Bearer ${grant.capability}` }
    });
    requireStatus(response, 200, "Download Upload bytes");
    const actual = new Uint8Array(await response.arrayBuffer());
    const expected = new Uint8Array(await picker.files[0].arrayBuffer());
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", actual));
    return {
      byteLength: actual.length,
      contentHash: `sha256:${Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("")}`,
      bytesEqual: actual.length === expected.length &&
        actual.every((byte, index) => byte === expected[index])
    };
  }

  async function createJob() {
    const receipt = await request("POST", "/v1/jobs", {
      operation_ref: `upload-proof-job:${crypto.randomUUID()}`,
      project_ref: projectRef,
      analysis_kind_ref: "mol_from_1h_peaks",
      description: "Browser Upload attachment proof",
      specification: "Read the attached binary fixture."
    }, 201);
    return receipt.job_ref;
  }

  return {
    reserve,
    publish,
    finalize,
    download,
    readMetadata: (ref) => request("GET", `/v1/uploads/${ref}`),
    createJob,
    attach: (jobRef, uploadRefs) => request("PUT", `/v1/jobs/${jobRef}/uploads`, {
      upload_refs: uploadRefs
    }),
    readAttachments: (jobRef) => request("GET", `/v1/jobs/${jobRef}/uploads`)
  };
}

function fetchOptions() {
  return {
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.timeout(10_000)
  };
}

function requireStatus(response, expected, operation) {
  if (response.status !== expected) {
    // Response bodies can contain capabilities; diagnostics expose status only.
    throw new Error(`${operation} returned HTTP ${response.status}; required ${expected}.`);
  }
}

function requireTransferGrant(url, method, expectedMethod, uploadRef) {
  const expectedUrl = `${location.origin}/upload/v1/uploads/${uploadRef}/bytes`;
  if (url !== expectedUrl || method !== expectedMethod) {
    throw new Error("Transfer grant does not target the configured same-origin Upload route.");
  }
}
