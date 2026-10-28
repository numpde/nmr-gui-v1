import { readBoundedBody } from "./bounded-response-body";
import { parseJsonWithUniqueObjectNames } from "../protocol/strict-json";
import { isRecord } from "../protocol/object-shape";
import { redactText } from "../diagnostics/redaction";
import type { UploadPublicationGrant } from "./upload-transfer-api";

export type UploadTransferProblem = Readonly<{ code: string; detail: string }>;

export type UploadBytePublicationResult =
  | Readonly<{ status: "success"; httpStatus: 201 }>
  | Readonly<{ status: "unconfirmed"; httpStatus?: number; message: string; transferProblem?: UploadTransferProblem }>;

/** Sends the selected bytes directly; bearer material never enters request diagnostics. */
export async function runUploadBytePublication(request: Readonly<{
  file: Blob; grant: UploadPublicationGrant; signal: AbortSignal;
}>, fetchImpl: typeof fetch = globalThis.fetch): Promise<UploadBytePublicationResult> {
  if (request.file.size !== request.grant.expectedByteLength) {
    throw new Error("Upload publication must use the file reserved for this Upload.");
  }
  let response: Response;
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(120_000)]);
  try {
    response = await fetchImpl(request.grant.uploadUrl, {
      method: "PUT", body: request.file,
      headers: { Authorization: `Bearer ${request.grant.capability}`, "Content-Type": "application/octet-stream" },
      credentials: "omit", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer",
      signal
    });
  } catch (error) {
    if (!(error instanceof TypeError) && !signal.aborted) throw error;
    /**
     * @displayWhen Publication throws a network error or is aborted after handoff.
     * @evidence The client has no receipt; finalization checks the stored bytes for this Upload identity.
     */
    return { status: "unconfirmed", message: "The upload service did not confirm receipt. The file may have arrived. Select “Finalize upload” to check the received file and finish the upload." };
  }
  if (response.status === 201) {
    await response.body?.cancel().catch(() => undefined);
    return { status: "success", httpStatus: 201 };
  }
  const transferProblem = await readTransferProblem(response, request.grant);
  return {
    status: "unconfirmed", httpStatus: response.status,
    ...(transferProblem === undefined ? {} : { transferProblem }),
    message: transferProblem === undefined
      ? `The upload service returned HTTP ${response.status}. The file may have arrived. Select “Finalize upload” to check the received file and finish the upload.`
      : `The upload service returned HTTP ${response.status} (${transferProblem.code}): ${transferProblem.detail} This response does not confirm finalization.`
  };
}

/** Wire authority: nmr_api/upload_transfer_http.py:_send_transfer_error; 64 KiB is the GUI's error-display bound. */
async function readTransferProblem(response: Response, grant: UploadPublicationGrant): Promise<UploadTransferProblem | undefined> {
  if (response.status < 400 || response.status > 599 || response.headers.get("content-type") !== "application/json" ||
      response.headers.get("cache-control") !== "no-store") {
    await response.body?.cancel().catch(() => undefined);
    return undefined;
  }
  try {
    const value = parseJsonWithUniqueObjectNames(await readBoundedBody(response, 64 * 1024));
    if (!isRecord(value) || Object.keys(value).length !== 2 || typeof value.code !== "string" ||
        !/^[a-z][a-z0-9_]{0,127}$/.test(value.code) || typeof value.detail !== "string" || value.detail.trim() === "") return undefined;
    const secrets = [grant.capability, grant.uploadUrl];
    return Object.freeze({ code: redactText(value.code, secrets), detail: redactText(value.detail, secrets) });
  } catch {
    return undefined;
  }
}
