import { retryableReadFailure, readRetryDelay, waitForReadRetry, READ_RETRY_WINDOW_MS } from "./signed-read-retry";
import type { Rfc9421SignedRequest } from "../../auth/rfc9421-signing";
import {
  createDeveloperRequestLedgerController,
  type DeveloperRequestHistoryEntry
} from "../../diagnostics/developer-request-ledger";
import {
  developerRequestSnapshot,
  developerSnapshotFromResult,
  developerSnapshotFromReadFailure,
  freezeDeveloperSnapshot,
  type DeveloperSnapshot,
  type ReadDeveloperOwner,
  type ReadFailureContext
} from "./developer-request-evidence";
import {
  createRequestLifetimeRegistry,
  signedRequestOwnerIsMutation,
  type RequestLease,
  type SignedRequestOwner
} from "./request-lifetime";

export type SignedRequestRun<Owner extends SignedRequestOwner> =
  Readonly<{
    requestRunId: number;
    owner: Owner;
    lease: RequestLease<Owner>;
  }>;

export type SignedReadFailurePhase =
  "preparation" | ReadFailureContext["phase"];

export type SignedReadOptions<
  Owner extends ReadDeveloperOwner,
  Result
> = Readonly<{
  request: SignedRequestRun<Owner>;
  renderSecrets: readonly string[];
  prepare: () => Promise<Rfc9421SignedRequest<"GET", undefined>>;
  invoke: (
    signedRequest: Rfc9421SignedRequest<"GET", undefined>,
    signal: AbortSignal
  ) => Promise<Result>;
  sensitiveQueryNames?: readonly string[];
  accept: (
    result: Result,
    renderSecrets: readonly string[]
  ) => Pick<DeveloperSnapshot, "outcome">;
  ownsRequest?: () => boolean;
  fail: (phase: SignedReadFailurePhase, error: unknown) => void;
}>;

export type SignedRequestRuntime = Readonly<{
  begin: <Owner extends SignedRequestOwner>(
    owner: Owner
  ) => SignedRequestRun<Owner>;
  isCurrent: (request: SignedRequestRun<SignedRequestOwner>) => boolean;
  release: (request: SignedRequestRun<SignedRequestOwner>) => void;
  cancel: (owner: SignedRequestOwner) => void;
  captureCancellation: (owner: SignedRequestOwner) => () => void;
  cancelMany: (owners: readonly SignedRequestOwner[], isCurrent?: () => boolean) => void;
  cancelAll: () => void;
  publishHandoff: <Owner extends SignedRequestOwner>(
    snapshot: DeveloperSnapshot<Owner>,
    request: SignedRequestRun<Owner>
  ) => boolean;
  publishSettlement: <Owner extends SignedRequestOwner>(
    snapshot: DeveloperSnapshot<Owner>,
    request: SignedRequestRun<Owner>
  ) => boolean;
  executeRead: <Owner extends ReadDeveloperOwner, Result>(
    options: SignedReadOptions<Owner, Result>
  ) => Promise<void>;
  readHistory: () => readonly DeveloperRequestHistoryEntry<DeveloperSnapshot>[];
  subscribe: (listener: () => void) => () => void;
}>;

export function createSignedRequestRuntime(
  now?: () => string,
  minimumReadDurationMs = 0
): SignedRequestRuntime {
  const lifetimes = createRequestLifetimeRegistry();
  const ledger = createDeveloperRequestLedgerController<DeveloperSnapshot>(now);

  const begin = <Owner extends SignedRequestOwner>(owner: Owner) => {
    const run = ledger.begin(owner);
    const lease = lifetimes.begin(owner);
    return Object.freeze({ ...run, lease });
  };

  const isCurrent = (request: SignedRequestRun<SignedRequestOwner>) =>
    lifetimes.isCurrent(request.lease);

  const release = (request: SignedRequestRun<SignedRequestOwner>) => {
    lifetimes.releaseController(request.lease);
  };

  const publishSnapshot = <Owner extends SignedRequestOwner>(
    snapshot: DeveloperSnapshot<Owner>,
    request: SignedRequestRun<Owner>
  ) => {
    if (!isCurrent(request)) return false;
    ledger.publish(freezeDeveloperSnapshot(snapshot), request);
    return true;
  };

  const settleWhenAborted = <Owner extends SignedRequestOwner>(
    snapshot: DeveloperSnapshot<Owner>,
    request: SignedRequestRun<Owner>
  ) => {
    const settle = () => {
      const stopped = freezeDeveloperSnapshot({
        ...snapshot,
        outcome: {
          kind: "client",
          cause: "stopped-waiting",
          message: signedRequestOwnerIsMutation(snapshot.owner)
            ? "The GUI stopped waiting before the API confirmed whether this mutation was accepted."
            : "The GUI stopped waiting for this request."
        }
      });
      ledger.revise(
        request.requestRunId,
        snapshot.owner,
        (current) => current.outcome === undefined ? stopped : current
      );
    };
    if (request.lease.signal.aborted) {
      settle();
    } else {
      request.lease.signal.addEventListener("abort", settle, { once: true });
    }
  };

  const publishHandoff = <Owner extends SignedRequestOwner>(
    snapshot: DeveloperSnapshot<Owner>,
    request: SignedRequestRun<Owner>
  ) => {
    if (!publishSnapshot(snapshot, request)) return false;
    settleWhenAborted(snapshot, request);
    return true;
  };

  const publishSettlement = <Owner extends SignedRequestOwner>(
    snapshot: DeveloperSnapshot<Owner>,
    request: SignedRequestRun<Owner>
  ) => publishSnapshot(snapshot, request);

  async function executeRead<
    Owner extends ReadDeveloperOwner,
    Result
  >({
    request,
    renderSecrets,
    prepare,
    invoke,
    sensitiveQueryNames = [],
    accept,
    ownsRequest,
    fail
  }: SignedReadOptions<Owner, Result>): Promise<void> {
    const minimumDuration = minimumReadDurationMs === 0
      ? null
      : new Promise<void>((resolve) => {
          setTimeout(resolve, minimumReadDurationMs);
        });
    const evidenceSecrets = Object.freeze([...renderSecrets]);
    const requestIsCurrent = () =>
      isCurrent(request) && (ownsRequest?.() ?? true);
    let failureContext: ReadFailureContext | null = null;
    let attempt = request;
    const retryDeadline = Date.now() + READ_RETRY_WINDOW_MS;
    try {
      if (!requestIsCurrent()) return;
      let signedRequest = await prepare();
      for (let retries = 0; ; retries += 1) {
        if (!requestIsCurrent()) return;
        const requestSnapshot = developerRequestSnapshot({
          owner: request.owner,
          method: signedRequest.method,
          url: signedRequest.url,
          headers: signedRequest.headers,
          secrets: evidenceSecrets,
          sensitiveQueryNames
        });
        if (!publishHandoff(requestSnapshot, attempt)) return;
        failureContext = { snapshot: requestSnapshot, phase: "port" };
        const result = await invoke(signedRequest, request.lease.signal);
        failureContext = { snapshot: requestSnapshot, phase: "response-processing" };
        if (!requestIsCurrent()) return;
        const temporaryFailure = retryableReadFailure(result);
        const delay = temporaryFailure === undefined
          ? undefined : readRetryDelay(temporaryFailure, retries, retryDeadline);
        if (temporaryFailure !== undefined && delay !== undefined) {
          publishSettlement({
            ...requestSnapshot,
            ...developerSnapshotFromResult(temporaryFailure, evidenceSecrets)
          }, attempt);
          await waitForReadRetry(delay, request.lease.signal);
          if (!requestIsCurrent()) return;
          if (Date.now() < retryDeadline) {
            failureContext = null;
            // Every attempt needs a fresh signature and nonce, within the same read lease.
            signedRequest = await prepare();
            if (!requestIsCurrent()) return;
            if (Date.now() < retryDeadline) {
              attempt = { ...ledger.begin(request.owner), lease: request.lease };
              continue;
            }
          }
          failureContext = { snapshot: requestSnapshot, phase: "response-processing" };
        }
        if (minimumDuration !== null) await minimumDuration;
        if (!requestIsCurrent()) return;
        const outcome = accept(result, evidenceSecrets);
        publishSettlement({ ...requestSnapshot, ...outcome }, attempt);
        return;
      }
    } catch (error) {
      if (minimumDuration !== null) await minimumDuration;
      if (!requestIsCurrent()) return;
      fail(failureContext?.phase ?? "preparation", error);
      if (failureContext !== null) {
        publishSettlement(
          developerSnapshotFromReadFailure(failureContext),
          attempt
        );
      }
    } finally {
      if (minimumDuration !== null) await minimumDuration;
      release(request);
    }
  }

  return Object.freeze({
    begin,
    isCurrent,
    release,
    cancel: lifetimes.cancel,
    captureCancellation: lifetimes.captureCancellation,
    cancelMany: lifetimes.cancelMany,
    cancelAll: lifetimes.cancelAll,
    publishHandoff,
    publishSettlement,
    executeRead,
    readHistory: ledger.read,
    subscribe: ledger.subscribe
  });
}
