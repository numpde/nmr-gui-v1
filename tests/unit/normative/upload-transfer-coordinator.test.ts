import { workspaceUpdatePorts } from "../helpers/workspace-update-ports";
import { applyWorkspaceUpdateEvent } from "../../../src/features/workspace/workspace-update-policy";
import { UPLOAD_FINALIZE_OPERATION, UPLOAD_PUBLISH_CAPABILITY_OPERATION } from "../../../src/api/upload-transfer-api";
import { describe, expect, it, vi } from "vitest";
import { runUploadPublishCapability as publishThroughTransport, runUploadFinalize as finalizeThroughTransport } from "../../../src/api/upload-transfer-api";
import { publicProblemResponse } from "../helpers/public-problem-response";
import { createApiClient } from "../../../src/api/client";
import { requireOperationRef } from "../../../src/api/operation-ref";
import { requirePrincipalRef } from "../../../src/api/principal-ref";
import { projectRef } from "../helpers/public-api-refs";
import { isUploadRef } from "../../../src/api/upload-metadata";
import { importClientSigningJson } from "../../../src/auth/client-signing-credential";
import { buildRfc9421SigningMaterial, signRfc9421SigningMaterial } from "../../../src/auth/rfc9421-signing";
import { createUploadTransferController } from "../../../src/features/workspace/upload-transfer-controller";
import { createUploadTransferCoordinator } from "../../../src/features/workspace/coordinators/upload-transfer-coordinator";
import { createSignedRequestRuntime } from "../../../src/features/workspace/signed-request-runtime";
import { createSignedRequestPreparer } from "../../../src/features/workspace/signed-request-preparation";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";

type Ports = Parameters<typeof createUploadTransferCoordinator>[0] & { refreshUploads: (scope: import("../../../src/features/workspace/project-request-scope").ProjectRequestScope) => void };
const imported = await importClientSigningJson(CLIENT_SIGNING_JSON);
const credential = { ...imported, principalRef: requirePrincipalRef("test principal", imported.principalRef) };
const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
  principalRef: credential.principalRef, projectRef: projectRef("project:alpha") };
const uploadRef = `upload:sha256:${"a".repeat(64)}`;
if (!isUploadRef(uploadRef)) throw new Error("Invalid test Upload reference.");
const upload = { uploadRef, projectRef: scope.projectRef, byteLength: 3, createdAt: "2026-09-09T00:00:00Z" };
const finalized = { ...upload, contentHash: `sha256:${"b".repeat(64)}`, finalizedAt: "2026-09-09T00:01:00Z" };
const file = new File([new Uint8Array([0, 128, 255])], "spectrum.bin.zip", { type: "application/zip" });

function fixture(overrides: Partial<Ports> = {}) {
  const controller = createUploadTransferController();
  const signedRequests = createSignedRequestRuntime();
  const ports: Ports = {
    controller, signedRequests, reportOutcome: vi.fn(),
    preparer: createSignedRequestPreparer({ buildSigningMaterial: buildRfc9421SigningMaterial, signSigningMaterial: signRfc9421SigningMaterial }),
    createOperationRef: () => requireOperationRef("test operation", "operation:upload-create:one"),
    readScope: () => scope, readCredential: () => credential, credentialIsUsable: () => true,
    readApiClient: () => createApiClient({ nmrApiOrigin: scope.apiOrigin }),
    armTabLocalRecovery: vi.fn(), refreshUploads: vi.fn(),
    onUpdateEvent: event => applyWorkspaceUpdateEvent(event, workspaceUpdatePorts({
      readProjectScope: () => ports.readScope(), refreshUploadsAfterMutation: scope => ports.refreshUploads(scope)
    })),
    runUploadCreate: vi.fn<Ports["runUploadCreate"]>(async () => ({ status: "success", httpStatus: 201, response: upload })),
    runUploadPublishCapability: vi.fn<Ports["runUploadPublishCapability"]>(async () => ({ status: "success", httpStatus: 200,
      response: { uploadRef: upload.uploadRef, uploadUrl: "https://store.example.test/private-grant-path", capability: "private-bearer", expectedByteLength: 3 } })),
    runUploadBytePublication: vi.fn<Ports["runUploadBytePublication"]>(async () => ({ status: "success", httpStatus: 201 })),
    runUploadFinalize: vi.fn<Ports["runUploadFinalize"]>(async () => ({ status: "success", httpStatus: 200, response: finalized })),
    ...overrides
  };
  return { ports, controller, signedRequests, coordinator: createUploadTransferCoordinator(ports) };
}

describe("Upload transfer recovery", () => {
  it("does not claim transmission when recovery arming fails before invocation", async () => {
    const f = fixture({ armTabLocalRecovery: () => { throw new Error("Could not arm recovery"); } });
    f.coordinator.start(scope, file, "");
    await vi.waitFor(() => expect(f.controller.read().status).toBe("recovery"));
    expect(f.ports.runUploadCreate).not.toHaveBeenCalled();
    expect(JSON.stringify(f.controller.read())).not.toContain("was sent");
  });

  it("retains a timeout diagnosis without reporting a network failure", async () => {
    const f = fixture({ runUploadCreate: vi.fn<Ports["runUploadCreate"]>(async () => ({
      status: "unconfirmed", transportCause: "timeout", message: "No response arrived before the timeout."
    })) });
    f.coordinator.start(scope, file, "");
    await vi.waitFor(() => expect(f.controller.read().status).toBe("recovery"));
    expect(JSON.stringify(f.signedRequests.readHistory())).toContain('"cause":"timeout"');
    expect(JSON.stringify(f.signedRequests.readHistory())).not.toContain('"cause":"network-error"');
  });

  it("signs literal Upload routes and keeps grants out of state and diagnostics", async () => {
    const f = fixture();
    f.coordinator.start(scope, file, "Raw spectrum");
    await vi.waitFor(() => expect(f.controller.read().status).toBe("success"));
    expect(f.ports.refreshUploads).toHaveBeenCalledTimes(2);
    expect(f.ports.refreshUploads).toHaveBeenNthCalledWith(1, scope);
    expect(f.ports.refreshUploads).toHaveBeenNthCalledWith(2, scope);
    expect(f.ports.runUploadPublishCapability).toHaveBeenCalledWith(expect.objectContaining({
      signedRequest: expect.objectContaining({ url: `${scope.apiOrigin}/v1/uploads/${uploadRef}/publish-capability` })
    }));
    expect(vi.mocked(f.ports.runUploadPublishCapability).mock.calls[0]![0].signedRequest.body).toBeUndefined();
    expect(f.ports.runUploadBytePublication).toHaveBeenCalledWith(expect.objectContaining({ file }));
    const visible = JSON.stringify([f.controller.read(), f.signedRequests.readHistory()]);
    expect(visible).not.toContain("private-bearer");
    expect(visible).not.toContain("private-grant-path");
  });

  it("retries the identical reservation after its response is lost", async () => {
    const runUploadCreate = vi.fn<Ports["runUploadCreate"]>()
      .mockResolvedValueOnce({ status: "unconfirmed", message: "Response lost." })
      .mockResolvedValue({ status: "success", httpStatus: 200, response: upload });
    const f = fixture({ runUploadCreate });
    f.coordinator.start(scope, file, "Exact description");
    await vi.waitFor(() => expect(f.controller.read().status).toBe("recovery"));
    const recovery = f.controller.read();
    if (recovery.status !== "recovery") throw new Error("Expected recovery.");
    f.coordinator.start(scope, new File(["other"], "other.zip", { type: "application/zip" }), "Other");
    expect(runUploadCreate).toHaveBeenCalledTimes(1);
    f.coordinator.retry(recovery);
    await vi.waitFor(() => expect(f.controller.read().status).toBe("success"));
    expect(runUploadCreate.mock.calls[1]![0].signedRequest.body).toBe(runUploadCreate.mock.calls[0]![0].signedRequest.body);
    expect(f.ports.runUploadBytePublication).toHaveBeenCalledWith(expect.objectContaining({ file }));
  });

  it.each([undefined, 409, 500])("checks same-Upload finalization after store failure %s", async (httpStatus) => {
    const f = fixture({ runUploadBytePublication: vi.fn<Ports["runUploadBytePublication"]>(async () => ({ status: "unconfirmed", ...(httpStatus === undefined ? {} : { httpStatus }), message: "Store response lost." })) });
    f.coordinator.start(scope, file, "");
    await vi.waitFor(() => expect(f.controller.read().status).toBe("recovery"));
    const recovery = f.controller.read();
    if (recovery.status !== "recovery") throw new Error("Expected recovery.");
    expect(recovery).toMatchObject({ step: { kind: "finalize", upload }, retry: "same-step" });
    f.coordinator.retry(recovery);
    await vi.waitFor(() => expect(f.controller.read().status).toBe("success"));
    expect(f.ports.runUploadCreate).toHaveBeenCalledTimes(1);
    expect(f.ports.runUploadBytePublication).toHaveBeenCalledTimes(1);
    expect(f.ports.runUploadFinalize).toHaveBeenCalledWith(expect.objectContaining({ upload }));
  });

  it.each([
    ["upload_transfer_publish_effect_uncertain", 503, "operator", "finalize"],
    ["upload_transfer_slots_exhausted", 503, "same-step", "finalize"],
    ["unrecognized_transfer_cause", 503, "same-step", "finalize"],
    ["upload_transfer_filesystem_full", 507, "operator", "publish"]
  ] as const)("uses disclosed transfer cause %s for diagnosis and phase admission", async (code, httpStatus, retry, step) => {
    const f = fixture({ runUploadBytePublication: vi.fn<Ports["runUploadBytePublication"]>()
      .mockResolvedValueOnce({ status: "unconfirmed", httpStatus, message: "Transfer service reported a problem.",
        transferProblem: { code, detail: "Disclosed transfer cause." } })
      .mockResolvedValueOnce({ status: "success", httpStatus: 201 }) });
    f.coordinator.start(scope, file, "");
    await vi.waitFor(() => expect(f.controller.read().status).toBe("recovery"));
    const recovery = f.controller.read();
    if (recovery.status !== "recovery") throw new Error("Expected recovery.");
    expect(recovery).toMatchObject({ retry, step: { kind: step, upload } });
    expect(f.ports.runUploadFinalize).not.toHaveBeenCalled();
    if (retry === "operator") {
      f.coordinator.retry(recovery);
      expect(f.ports.runUploadFinalize).not.toHaveBeenCalled();
      f.coordinator.retryAfterDiagnosis(recovery);
    } else f.coordinator.retry(recovery);
    await vi.waitFor(() => expect(f.controller.read().status).toBe("success"));
    expect(f.ports.runUploadFinalize).toHaveBeenCalledWith(expect.objectContaining({ upload }));
    expect(f.ports.runUploadBytePublication).toHaveBeenCalledTimes(step === "publish" ? 2 : 1);
    expect(f.ports.runUploadPublishCapability).toHaveBeenCalledTimes(step === "publish" ? 2 : 1);
    expect(f.ports.runUploadBytePublication).toHaveBeenLastCalledWith(expect.objectContaining({ file }));
    expect(f.ports.runUploadCreate).toHaveBeenCalledTimes(1);
  });

  it("requires explicit operator diagnosis before retrying finalization HTTP 500", async () => {
    const runUploadFinalize = vi.fn<Ports["runUploadFinalize"]>()
      .mockResolvedValueOnce({ status: "unconfirmed", httpStatus: 500, evidence: { problem: { status: 500, title: "Internal error", requestId: "request:failure" }, problemSource: "problem-json" }, message: "Diagnosis required." })
      .mockResolvedValue({ status: "success", httpStatus: 200, response: finalized });
    const f = fixture({ runUploadFinalize });
    f.coordinator.start(scope, file, "");
    await vi.waitFor(() => expect(f.controller.read().status).toBe("recovery"));
    const recovery = f.controller.read();
    if (recovery.status !== "recovery") throw new Error("Expected recovery.");
    f.coordinator.retry(recovery);
    expect(f.controller.read()).toBe(recovery);
    expect(runUploadFinalize).toHaveBeenCalledTimes(1);
    f.coordinator.retryAfterDiagnosis(recovery);
    await vi.waitFor(() => expect(f.controller.read().status).toBe("success"));
    expect(f.ports.runUploadCreate).toHaveBeenCalledTimes(1);
  });

  it("retains interrupted reservation identity and rejects its late settlement", async () => {
    let settle!: (value: Awaited<ReturnType<Ports["runUploadCreate"]>>) => void;
    const f = fixture({ runUploadCreate: vi.fn<Ports["runUploadCreate"]>(() => new Promise((resolve) => { settle = resolve; })) });
    f.coordinator.start(scope, file, "");
    await vi.waitFor(() => expect(f.ports.runUploadCreate).toHaveBeenCalledTimes(1));
    f.signedRequests.cancelAll();
    f.controller.interrupt();
    const recovery = f.controller.read();
    settle({ status: "success", httpStatus: 201, response: upload });
    await Promise.resolve();
    expect(f.controller.read()).toBe(recovery);
    expect(f.ports.runUploadPublishCapability).not.toHaveBeenCalled();
  });
});


it("keeps API correction text while redacting echoed request values from Upload recovery", async () => {
  const description = "private sample description";
  const f = fixture({ runUploadCreate: vi.fn<Ports["runUploadCreate"]>(async ({ signedRequest }) => ({
    status: "rejected", httpStatus: 400,
    message: `Check the description limit. ${signedRequest.body} ${credential.credentialId} ${scope.projectRef}`
  })) });
  f.coordinator.start(scope, file, description);
  await vi.waitFor(() => expect(f.controller.read().status).toBe("recovery"));
  const recovery = f.controller.read();
  if (recovery.status !== "recovery") throw new Error("Expected Upload recovery.");
  expect(recovery.failure.message).toContain("Check the description limit");
  for (const secret of [description, credential.credentialId, scope.projectRef]) {
    expect(recovery.failure.message).not.toContain(secret);
    expect(JSON.stringify(f.signedRequests.readHistory())).not.toContain(secret);
  }
});


it.each(["a", "Upload"])("keeps error prose readable with description %s", async description => {
  const message = "Upload reservation was rejected. Check the description limit.";
  const f = fixture({ runUploadCreate: vi.fn<Ports["runUploadCreate"]>(async () => ({ status: "rejected", httpStatus: 400, message })) });
  f.coordinator.start(scope, file, description);
  await vi.waitFor(() => expect(f.controller.read().status).toBe("recovery"));
  const recovery = f.controller.read();
  if (recovery.status !== "recovery") throw new Error("Expected Upload recovery.");
  expect(recovery.failure.message).toBe(message);
});


it.each(["rejected", "unconfirmed"] as const)("uses %s finalization evidence to choose a recovery step", async status => {
  const runUploadFinalize = vi.fn<Ports["runUploadFinalize"]>()
    .mockResolvedValueOnce({ status, httpStatus: 409, message: "Finalization response." })
    .mockResolvedValue({ status: "success", httpStatus: 200, response: finalized });
  const f = fixture({ runUploadFinalize });
  f.coordinator.start(scope, file, "");
  await vi.waitFor(() => expect(f.controller.read().status).toBe("recovery"));
  const recovery = f.controller.read();
  if (recovery.status !== "recovery") throw new Error("Expected Upload recovery.");
  expect(recovery.retry).toBe("same-step");
  f.coordinator.retry(recovery);
  await vi.waitFor(() => expect(f.controller.read().status).toBe("success"));
  expect(f.ports.runUploadCreate).toHaveBeenCalledOnce();
  expect(f.ports.runUploadPublishCapability).toHaveBeenCalledTimes(1);
  expect(f.ports.runUploadBytePublication).toHaveBeenCalledTimes(1);
  expect(runUploadFinalize).toHaveBeenCalledTimes(2);
});


it.each([
  ["upload_finalize_storage_cleanup_unconfirmed", true, "operator"],
  ["upload_finalize_storage_authorization_rejected", true, "operator"],
  ["upload_finalize_storage_admission_stopped", true, "operator"],
  ["upload_finalize_storage_slots_exhausted", true, "same-step"],
  ["upload_finalize_storage_connection_timeout", true, "same-step"],
  ["upload_finalize_storage_cleanup_unconfirmed", false, "same-step"]
] as const)("uses admitted finalization cause %s (verified %s) for recovery", async (code, verified, retry) => {
  const response = publicProblemResponse(UPLOAD_FINALIZE_OPERATION, 503, { code, type: "urn:nmr-api:problem:service-unavailable" });
  if (!verified) response.headers.delete("cache-control");
  const runUploadFinalize = vi.fn<Ports["runUploadFinalize"]>()
    .mockImplementationOnce(request => finalizeThroughTransport(request, vi.fn(async () => response)))
    .mockResolvedValue({ status: "success", httpStatus: 200, response: finalized });
  const f = fixture({ runUploadFinalize });
  f.coordinator.start(scope, file, "");
  await vi.waitFor(() => expect(f.controller.read().status).toBe("recovery"));
  const recovery = f.controller.read();
  if (recovery.status !== "recovery") throw new Error("Expected recovery.");
  expect(recovery).toMatchObject({ retry, step: { kind: "finalize", upload } });
  f.coordinator.retry(recovery);
  if (retry === "operator") {
    expect(f.controller.read()).toBe(recovery);
    expect(runUploadFinalize).toHaveBeenCalledOnce();
    f.coordinator.retryAfterDiagnosis(recovery);
  }
  await vi.waitFor(() => expect(f.controller.read().status).toBe("success"));
  expect(runUploadFinalize).toHaveBeenLastCalledWith(expect.objectContaining({ upload }));
  expect(runUploadFinalize.mock.calls[1]![0].signedRequest.headers).not.toEqual(runUploadFinalize.mock.calls[0]![0].signedRequest.headers);
  expect(f.ports.runUploadCreate).toHaveBeenCalledOnce();
  expect(f.ports.runUploadBytePublication).toHaveBeenCalledOnce();
});


it.each([
  ["upload_finalize_bytes_absent", true, true, "operator"],
  ["upload_finalize_bytes_incomplete", true, true, "operator"],
  ["upload_finalize_bytes_absent", false, true, "republish"],
  ["upload_finalize_bytes_incomplete", false, true, "republish"],
  ["upload_finalize_bytes_absent", true, false, "same-step"]
] as const)("recovers %s with prior publication success %s and verified evidence %s", async (code, published, verified, retry) => {
  const response = publicProblemResponse(UPLOAD_FINALIZE_OPERATION, 409, { code });
  if (!verified) response.headers.delete("cache-control");
  const runUploadFinalize = vi.fn<Ports["runUploadFinalize"]>()
    .mockImplementationOnce(request => finalizeThroughTransport(request, vi.fn(async () => response)))
    .mockResolvedValue({ status: "success", httpStatus: 200, response: finalized });
  const runUploadBytePublication = vi.fn<Ports["runUploadBytePublication"]>()
    .mockResolvedValueOnce(published ? { status: "success", httpStatus: 201 } : { status: "unconfirmed", message: "Response lost." })
    .mockResolvedValue({ status: "success", httpStatus: 201 });
  const f = fixture({ runUploadFinalize, runUploadBytePublication });
  f.coordinator.start(scope, file, "Retain description");
  await vi.waitFor(() => expect(f.controller.read().status).toBe("recovery"));
  if (!published) {
    const pending = f.controller.read();
    if (pending.status !== "recovery") throw new Error("Expected publication recovery.");
    f.coordinator.retry(pending);
    await vi.waitFor(() => expect(runUploadFinalize).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(f.controller.read().status).toBe("recovery"));
  }
  const recovery = f.controller.read();
  if (recovery.status !== "recovery") throw new Error("Expected conflict recovery.");
  expect(recovery.retry).toBe(retry);
  expect(recovery.transfer.file).toBe(file);
  expect(recovery.transfer.reservation.description).toBe("Retain description");
  f.coordinator.retry(recovery);
  if (retry === "operator") {
    expect(f.controller.read()).toBe(recovery);
    expect(runUploadBytePublication).toHaveBeenCalledOnce();
    f.coordinator.retryAfterDiagnosis(recovery);
  }
  await vi.waitFor(() => expect(f.controller.read().status).toBe("success"));
  expect(runUploadBytePublication).toHaveBeenCalledTimes(verified ? 2 : 1);
  expect(f.ports.runUploadPublishCapability).toHaveBeenCalledTimes(verified ? 2 : 1);
  expect(f.ports.runUploadCreate).toHaveBeenCalledOnce();
  expect(runUploadFinalize).toHaveBeenLastCalledWith(expect.objectContaining({ upload }));
});

it("starts a deliberate new Upload after disclosed removal while retaining the file, description and previous identity", async () => {
  const replacement = { ...upload, uploadRef: `upload:sha256:${"c".repeat(64)}` as typeof upload.uploadRef };
  const response = publicProblemResponse(UPLOAD_FINALIZE_OPERATION, 409,
    { code: "upload_finalize_removal_scheduled" });
  const runUploadFinalize = vi.fn<Ports["runUploadFinalize"]>()
    .mockImplementationOnce(request => finalizeThroughTransport(request, vi.fn(async () => response)))
    .mockResolvedValue({ status: "success", httpStatus: 200, response: { ...finalized, ...replacement } });
  let nextReservation!: Parameters<Ports["runUploadCreate"]>[0];
  const runUploadCreate = vi.fn<Ports["runUploadCreate"]>()
    .mockResolvedValueOnce({ status: "success", httpStatus: 201, response: upload })
    .mockImplementationOnce(async request => { nextReservation = request; return { status: "unconfirmed", message: "Reservation response lost." }; });
  const f = fixture({ runUploadFinalize, runUploadCreate, createOperationRef: vi.fn()
    .mockReturnValueOnce(requireOperationRef("test", "operation:first"))
    .mockReturnValueOnce(requireOperationRef("test", "operation:replacement")) });
  f.coordinator.start(scope, file, "Original description");
  await vi.waitFor(() => expect(f.controller.read().status).toBe("recovery"));
  const recovery = f.controller.read();
  if (recovery.status !== "recovery") throw new Error("Expected removal recovery.");
  expect(recovery.retry).toBe("new-upload");
  expect(runUploadCreate).toHaveBeenCalledOnce();
  f.coordinator.retry(recovery);
  await vi.waitFor(() => expect(runUploadCreate).toHaveBeenCalledTimes(2));
  await vi.waitFor(() => expect(f.controller.read().status).toBe("recovery"));
  const replacementRecovery = f.controller.read();
  if (replacementRecovery.status !== "recovery") throw new Error("Expected retained reservation.");
  expect(replacementRecovery.transfer).toMatchObject({ file, previousUploadRefs: [upload.uploadRef],
    reservation: { description: "Original description", operationRef: "operation:replacement" } });
  expect(replacementRecovery.transfer.file).toBe(file);
  expect(nextReservation.reservation.operationRef).not.toBe(recovery.transfer.reservation.operationRef);
  expect(runUploadFinalize).toHaveBeenCalledOnce();
  expect(f.ports.runUploadBytePublication).toHaveBeenCalledOnce();
  runUploadCreate.mockResolvedValue({ status: "success", httpStatus: 200, response: replacement });
  f.coordinator.retry(replacementRecovery);
  await vi.waitFor(() => expect(f.controller.read().status).toBe("success"));
  expect(runUploadCreate.mock.calls[2]![0].signedRequest.body).toBe(nextReservation.signedRequest.body);
  expect(runUploadFinalize).toHaveBeenLastCalledWith(expect.objectContaining({ upload: replacement }));
  expect(f.ports.runUploadBytePublication).toHaveBeenLastCalledWith(expect.objectContaining({ file }));
});


it.each([
  ["upload_publish_already_finalized", true], ["upload_publish_removal_scheduled", true],
  ["upload_publish_already_finalized", false], ["upload_publish_removal_scheduled", false]
] as const)("recovers publication refusal %s with verified evidence %s", async (code, verified) => {
  const response = publicProblemResponse(UPLOAD_PUBLISH_CAPABILITY_OPERATION, 409, { code });
  if (!verified) response.headers.delete("cache-control");
  const runUploadPublishCapability = vi.fn<Ports["runUploadPublishCapability"]>()
    .mockImplementationOnce(request => publishThroughTransport(request, vi.fn(async () => response)))
    .mockResolvedValue({ status: "unconfirmed", message: "Issuance response lost." });
  const runUploadCreate = vi.fn<Ports["runUploadCreate"]>()
    .mockResolvedValueOnce({ status: "success", httpStatus: 201, response: upload })
    .mockResolvedValue({ status: "unconfirmed", message: "Reservation response lost." });
  const f = fixture({ runUploadPublishCapability, runUploadCreate, createOperationRef: vi.fn()
    .mockReturnValueOnce(requireOperationRef("test", "operation:first"))
    .mockReturnValueOnce(requireOperationRef("test", "operation:replacement")) });
  f.coordinator.start(scope, file, "Retained description");
  await vi.waitFor(() => expect(f.controller.read().status).toBe("recovery"));
  const recovery = f.controller.read();
  if (recovery.status !== "recovery") throw new Error("Expected publication refusal.");
  expect(recovery.retry).toBe(verified ? "new-upload" : "same-step");
  expect(f.ports.runUploadBytePublication).not.toHaveBeenCalled();
  expect(f.ports.runUploadFinalize).not.toHaveBeenCalled();
  expect(runUploadCreate).toHaveBeenCalledOnce();
  f.coordinator.retry(recovery);
  await vi.waitFor(() => expect(f.controller.read().status).toBe("recovery"));
  expect(runUploadCreate).toHaveBeenCalledTimes(verified ? 2 : 1);
  expect(runUploadPublishCapability).toHaveBeenCalledTimes(verified ? 1 : 2);
  const next = f.controller.read();
  if (next.status !== "recovery") throw new Error("Expected retained recovery.");
  expect(next.transfer.file).toBe(file);
  expect(next.transfer.reservation.description).toBe("Retained description");
  if (verified) expect(next.transfer).toMatchObject({ previousUploadRefs: [upload.uploadRef],
    reservation: { operationRef: "operation:replacement" } });
  expect(f.ports.runUploadBytePublication).not.toHaveBeenCalled();
  expect(f.ports.runUploadFinalize).not.toHaveBeenCalled();
});

it("retains uncertain finalization when the same Upload retry is refused", async () => {
  const response = publicProblemResponse(UPLOAD_FINALIZE_OPERATION, 404,
    { code: "resource_not_found", detail: "Upload not found." });
  const runUploadFinalize = vi.fn<Ports["runUploadFinalize"]>()
    .mockResolvedValueOnce({ status: "unconfirmed", message: "Finalization response lost." })
    .mockImplementationOnce(request => finalizeThroughTransport(request, vi.fn(async () => response)));
  const f = fixture({ runUploadFinalize });
  f.coordinator.start(scope, file, "Retained description");
  await vi.waitFor(() => expect(f.controller.read().status).toBe("recovery"));
  const first = f.controller.read();
  if (first.status !== "recovery") throw new Error("Expected recovery.");
  f.coordinator.retry(first);
  await vi.waitFor(() => expect(f.controller.read()).toMatchObject({ status: "recovery", failure: { status: "rejected" } }));
  expect(f.controller.read()).toMatchObject({ transfer: {
    file, uncertainties: [{ step: { kind: "finalize", upload }, failure: { message: "Finalization response lost." } }]
  } });
  expect(runUploadFinalize.mock.calls[1]![0].signedRequest.url).toBe(runUploadFinalize.mock.calls[0]![0].signedRequest.url);
  expect(f.ports.runUploadCreate).toHaveBeenCalledOnce();
  expect(f.ports.runUploadBytePublication).toHaveBeenCalledOnce();
});

it("retains reservation uncertainty through a local refusal and clears it on its confirmed receipt", () => {
  const f = fixture();
  const first = f.controller.begin(scope, file, { operationRef: requireOperationRef("test", "operation:retained"),
    projectRef: scope.projectRef, byteLength: 3, filename: "spectrum.bin.zip", mediaType: "application/zip", description: "Draft" })!;
  f.controller.recordFailure(first, { status: "unconfirmed", message: "Reservation response lost." });
  const recovery = f.controller.read();
  if (recovery.status !== "recovery") throw new Error("Expected recovery.");
  const second = f.controller.resume(recovery, scope, "retry")!;
  f.controller.recordFailure(second, { status: "not-sent", message: "Signing unavailable." });
  expect(f.controller.read()).toMatchObject({ transfer: { uncertainties: [{ step: { kind: "reserve" } }] } });
  const refused = f.controller.read();
  if (refused.status !== "recovery") throw new Error("Expected recovery.");
  const third = f.controller.resume(refused, scope, "retry")!;
  const accepted = f.controller.advance(third, { kind: "publish", upload })!;
  expect(accepted.transfer.uncertainties).toEqual([]);
  f.controller.recordFailure(first, { status: "unconfirmed", message: "Stale response." });
  expect(f.controller.read()).toBe(accepted);
});

it("does not resolve an older Upload's uncertain finalization when a new Upload succeeds", async () => {
  const replacement = { ...upload, uploadRef: `upload:sha256:${"c".repeat(64)}` as typeof upload.uploadRef };
  const response = publicProblemResponse(UPLOAD_FINALIZE_OPERATION, 409,
    { code: "upload_finalize_removal_scheduled" });
  const f = fixture({
    runUploadCreate: vi.fn<Ports["runUploadCreate"]>().mockResolvedValueOnce({ status: "success", httpStatus: 201, response: upload })
      .mockResolvedValue({ status: "success", httpStatus: 201, response: replacement }),
    runUploadFinalize: vi.fn<Ports["runUploadFinalize"]>()
      .mockResolvedValueOnce({ status: "unconfirmed", message: "Earlier finalization response lost." })
      .mockImplementationOnce(request => finalizeThroughTransport(request, vi.fn(async () => response)))
      .mockResolvedValue({ status: "success", httpStatus: 200, response: { ...finalized, ...replacement } }),
    createOperationRef: vi.fn().mockReturnValueOnce(requireOperationRef("test", "operation:first"))
      .mockReturnValue(requireOperationRef("test", "operation:replacement"))
  });
  f.coordinator.start(scope, file, "Same file");
  await vi.waitFor(() => expect(f.controller.read().status).toBe("recovery"));
  const uncertain = f.controller.read();
  if (uncertain.status !== "recovery") throw new Error("Expected recovery.");
  f.coordinator.retry(uncertain);
  await vi.waitFor(() => expect(f.controller.read()).toMatchObject({ status: "recovery", retry: "new-upload" }));
  const removal = f.controller.read();
  if (removal.status !== "recovery") throw new Error("Expected recovery.");
  f.coordinator.retry(removal);
  await vi.waitFor(() => expect(f.controller.read().status).toBe("success"));
  expect(f.controller.read()).toMatchObject({ upload: replacement,
    uncertainties: [{ step: { kind: "finalize", upload }, failure: { message: "Earlier finalization response lost." } }] });
  const next = f.controller.begin({ ...scope, apiOrigin: "https://other-api.example.test" }, file, { operationRef: requireOperationRef("test", "operation:next"),
    projectRef: scope.projectRef, byteLength: 3, filename: "spectrum.bin.zip", mediaType: "application/zip", description: "Next upload" })!;
  expect(next.transfer.uncertainties).toHaveLength(1);
  f.controller.complete(next, finalized);
  expect(f.controller.read()).toMatchObject({ status: "success", uncertainties: [expect.objectContaining({ step: { kind: "finalize", upload } })] });
});

it("retains uncertain file publication when the finalization check is refused", async () => {
  const response = publicProblemResponse(UPLOAD_FINALIZE_OPERATION, 404,
    { code: "resource_not_found", detail: "Upload not found." });
  const f = fixture({
    runUploadBytePublication: vi.fn<Ports["runUploadBytePublication"]>().mockResolvedValue({ status: "unconfirmed", message: "File publication response lost." }),
    runUploadFinalize: request => finalizeThroughTransport(request, vi.fn(async () => response))
  });
  f.coordinator.start(scope, file, "");
  await vi.waitFor(() => expect(f.controller.read().status).toBe("recovery"));
  const recovery = f.controller.read();
  if (recovery.status !== "recovery") throw new Error("Expected recovery.");
  f.coordinator.retry(recovery);
  await vi.waitFor(() => expect(f.controller.read()).toMatchObject({ status: "recovery", failure: { status: "rejected" } }));
  expect(f.controller.read()).toMatchObject({ transfer: {
    uncertainties: [{ step: { kind: "publish", upload }, failure: { message: "File publication response lost." } }]
  } });
});

it("retains the interrupted publication phase without claiming finalization was attempted", () => {
  const f = fixture();
  const first = f.controller.begin(scope, file, { operationRef: requireOperationRef("test", "operation:interrupted"),
    projectRef: scope.projectRef, byteLength: 3, filename: "spectrum.bin.zip", mediaType: "application/zip", description: "" })!;
  f.controller.advance(first, { kind: "publish", upload });
  f.controller.interrupt();
  expect(f.controller.read()).toMatchObject({ step: { kind: "finalize" }, transfer: {
    uncertainties: [{ step: { kind: "publish", upload } }]
  } });
});

it.each(["cache-drift", "informative"])("shows %s diagnostics without admitting the apparent republish cause", async evidence => {
  let response = publicProblemResponse(UPLOAD_FINALIZE_OPERATION, 409,
    { code: "upload_finalize_bytes_absent" });
  const body = await response.clone().json();
  if (evidence === "cache-drift") response.headers.delete("cache-control");
  else {
    delete body.request_id;
    response = new Response(JSON.stringify(body), { status: 409, headers: response.headers });
  }
  const runUploadFinalize = vi.fn<Ports["runUploadFinalize"]>()
    .mockImplementationOnce(request => finalizeThroughTransport(request, vi.fn(async () => response)))
    .mockResolvedValue({ status: "success", httpStatus: 200, response: finalized });
  const f = fixture({ runUploadFinalize });
  f.coordinator.start(scope, file, "Retained file");
  await vi.waitFor(() => expect(f.controller.read().status).toBe("recovery"));
  const recovery = f.controller.read();
  if (recovery.status !== "recovery") throw new Error("Expected recovery.");
  expect(recovery).toMatchObject({ retry: "same-step", failure: { status: "unconfirmed" } });
  expect(recovery.failure.message).toContain(`Unverified response explanation: ${body.title}: ${body.detail}`);
  f.coordinator.retry(recovery);
  await vi.waitFor(() => expect(f.controller.read().status).toBe("success"));
  expect(f.ports.runUploadBytePublication).toHaveBeenCalledOnce();
  expect(f.ports.runUploadCreate).toHaveBeenCalledOnce();
  expect(runUploadFinalize).toHaveBeenLastCalledWith(expect.objectContaining({ upload }));
});

it("reports invalid explicit input without reserving an Upload", () => {
  const f = fixture();
  f.coordinator.start(scope, file, "\u0000");
  expect(f.ports.runUploadCreate).not.toHaveBeenCalled();
  expect(f.controller.read().status).toBe("idle");
  expect(f.ports.reportOutcome).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("Upload description is invalid"), "error");
});

it("reports only final completion, not successful intermediate transfer steps", async () => {
  const f = fixture();
  f.coordinator.start(scope, file, "");
  await vi.waitFor(() => expect(f.controller.read().status).toBe("success"));
  expect(f.ports.reportOutcome).toHaveBeenCalledExactlyOnceWith(`Upload ${upload.uploadRef}: File uploaded.`, "success");
});

it("reports an accepted failure once while retaining recovery", async () => {
  const f = fixture({ runUploadCreate: async () => ({ status: "unconfirmed", message: "Response lost." }) });
  f.coordinator.start(scope, file, "");
  await vi.waitFor(() => expect(f.controller.read().status).toBe("recovery"));
  expect(f.ports.reportOutcome).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("Response lost."), "error");
});

it("continues publication and finalization if the reservation list refresh fails", async () => {
  const f = fixture({ refreshUploads: vi.fn().mockImplementationOnce(() => { throw new Error("Refresh failed"); }) });
  f.coordinator.start(scope, file, "");
  await vi.waitFor(() => expect(f.controller.read().status).toBe("success"));
  expect(f.ports.runUploadBytePublication).toHaveBeenCalledOnce();
  expect(f.ports.runUploadFinalize).toHaveBeenCalledOnce();
  expect(f.ports.reportOutcome).toHaveBeenNthCalledWith(1, expect.stringContaining("File upload will continue"), "error");
  expect(f.ports.reportOutcome).toHaveBeenNthCalledWith(2, `Upload ${upload.uploadRef}: File uploaded.`, "success");
});

it("reports invalid prepared filenames before reserving an Upload", () => {
  const f = fixture();
  const invalid = new File(["bytes"], "a".repeat(256) + ".zip", { type: "application/zip" });
  f.coordinator.start(scope, invalid, "Description");
  expect(f.controller.read().status).toBe("idle");
  expect(f.ports.runUploadCreate).not.toHaveBeenCalled();
  expect(f.ports.reportOutcome).toHaveBeenCalledWith(expect.stringContaining("Rename the source"), "error");
});
