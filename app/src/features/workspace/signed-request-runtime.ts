import type { Rfc9421SignedRequest } from "../../auth/rfc9421-signing";
import {
  createDeveloperRequestLedgerController,
  type DeveloperRequestHistoryEntry
} from "../../diagnostics/developer-request-ledger";
import {
  developerRequestSnapshot,
  developerSnapshotFromReadFailure,
  freezeDeveloperSnapshot,
  type DeveloperSnapshot,
  type ReadDeveloperOwner,
  type ReadFailureContext
} from "./developer-request-evidence";
import {
  createRequestLifetimeRegistry,
  type RequestLease,
  type SignedRequestOwner
} from "./request-lifetime";

export type SignedRequestRun<Owner extends SignedRequestOwner> =
  Readonly<{
    requestRunId: number;
    owner: Owner;
    lease: RequestLease<Owner>;
  }>;

export type SignedBodylessContext<Method extends "GET" | "PUT"> = {
  signedRequest: Rfc9421SignedRequest<Method, undefined>;
  renderSecrets: string[];
};

export type SignedReadFailurePhase =
  "preparation" | ReadFailureContext["phase"];

export type SignedReadOptions<
  Owner extends ReadDeveloperOwner,
  Result
> = {
  request: SignedRequestRun<Owner>;
  prepare: () => Promise<SignedBodylessContext<"GET">>;
  invoke: (
    signed: SignedBodylessContext<"GET">,
    signal: AbortSignal
  ) => Promise<Result>;
  sensitiveQueryNames?: readonly string[];
  accept: (
    result: Result,
    signed: SignedBodylessContext<"GET">
  ) => Pick<DeveloperSnapshot, "outcome">;
  ownsRequest?: () => boolean;
  fail: (phase: SignedReadFailurePhase, error: unknown) => void;
};

export type SignedRequestRuntime = Readonly<{
  begin: <Owner extends SignedRequestOwner>(
    owner: Owner
  ) => SignedRequestRun<Owner>;
  isCurrent: (request: SignedRequestRun<SignedRequestOwner>) => boolean;
  release: (request: SignedRequestRun<SignedRequestOwner>) => void;
  cancel: (owner: SignedRequestOwner) => void;
  cancelMany: (owners: readonly SignedRequestOwner[]) => void;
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

const MUTATION_OWNERS = new Set<SignedRequestOwner>([
  "job-create",
  "job-cancellation",
  "job-description-update",
  "job-provider-selection-update"
]);

export function createSignedRequestRuntime(
  now?: () => string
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
          message: MUTATION_OWNERS.has(snapshot.owner)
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
    prepare,
    invoke,
    sensitiveQueryNames = [],
    accept,
    ownsRequest,
    fail
  }: SignedReadOptions<Owner, Result>): Promise<void> {
    const requestIsCurrent = () =>
      isCurrent(request) && (ownsRequest?.() ?? true);
    let failureContext: ReadFailureContext | null = null;
    try {
      const signed = await prepare();
      if (!requestIsCurrent()) return;
      const requestSnapshot = developerRequestSnapshot({
        owner: request.owner,
        method: signed.signedRequest.method,
        url: signed.signedRequest.url,
        headers: signed.signedRequest.headers,
        secrets: signed.renderSecrets,
        sensitiveQueryNames
      });
      if (!publishHandoff(requestSnapshot, request)) return;
      failureContext = { snapshot: requestSnapshot, phase: "port" };
      const result = await invoke(signed, request.lease.signal);
      failureContext = {
        snapshot: requestSnapshot,
        phase: "response-processing"
      };
      if (!requestIsCurrent()) return;
      const outcome = accept(result, signed);
      publishSettlement({ ...requestSnapshot, ...outcome }, request);
    } catch (error) {
      if (!requestIsCurrent()) return;
      fail(failureContext?.phase ?? "preparation", error);
      if (failureContext !== null) {
        publishSettlement(
          developerSnapshotFromReadFailure(failureContext),
          request
        );
      }
    } finally {
      release(request);
    }
  }

  return Object.freeze({
    begin,
    isCurrent,
    release,
    cancel: lifetimes.cancel,
    cancelMany: lifetimes.cancelMany,
    cancelAll: lifetimes.cancelAll,
    publishHandoff,
    publishSettlement,
    executeRead,
    readHistory: ledger.read,
    subscribe: ledger.subscribe
  });
}
