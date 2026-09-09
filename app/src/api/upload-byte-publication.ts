import { temporaryServiceExplanation } from "./problem-response";
import type { UploadPublicationGrant } from "./upload-transfer-api";

export type UploadBytePublicationResult =
  | Readonly<{ status: "success"; httpStatus: 201 }>
  | Readonly<{ status: "unconfirmed"; httpStatus?: number; message: string }>;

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
    return { status: "unconfirmed", message: "The upload service did not confirm receipt. The file may have arrived. Select Finalize upload to check the received file and finish the upload." };
  }
  try {
    await response.body?.cancel();
  } catch {
    // Cleanup cannot retract the publication status already received from the store.
  }
  const explanation = temporaryServiceExplanation(response.status);
  return response.status === 201 ? { status: "success", httpStatus: 201 } : {
      status: "unconfirmed", httpStatus: response.status,
      message: `The upload service returned HTTP ${response.status}.${explanation === undefined ? "" : ` ${explanation}`} The file may have arrived. Select Finalize upload to check the received file and finish the upload.`
  };
}
