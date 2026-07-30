/** Owns per-operation cancellation generations for signed browser requests. */
export const SIGNED_REQUEST_OWNERS = Object.freeze([
  "authentication-verification",
  "project-list",
  "analysis-kind-list",
  "analysis-provider-list",
  "job-list",
  "job-read",
  "job-provider-selection-read",
  "job-provider-selection-update",
  "job-create-observation",
  "job-description-update",
  "job-cancellation",
  "job-create",
  "execution-attempt-list",
  "result-list",
  "result-read"
] as const);

export type SignedRequestOwner = (typeof SIGNED_REQUEST_OWNERS)[number];

export type RequestLease<
  Owner extends SignedRequestOwner = SignedRequestOwner
> = Readonly<{
  owner: Owner;
  generation: number;
  signal: AbortSignal;
}>;

type Lifetime = {
  generation: number;
  controller: AbortController | null;
};

/** Create an isolated registry whose newer leases stale and abort older work. */
export function createRequestLifetimeRegistry() {
  const lifetimes = new Map<SignedRequestOwner, Lifetime>();

  function lifetime(owner: SignedRequestOwner): Lifetime {
    const current = lifetimes.get(owner);
    if (current !== undefined) return current;
    const created = { generation: 0, controller: null };
    lifetimes.set(owner, created);
    return created;
  }

  function cancel(owner: SignedRequestOwner) {
    const current = lifetime(owner);
    const controller = current.controller;
    current.generation += 1;
    current.controller = null;
    controller?.abort();
  }

  function begin<Owner extends SignedRequestOwner>(
    owner: Owner
  ): RequestLease<Owner> {
    cancel(owner);
    const current = lifetime(owner);
    const controller = new AbortController();
    current.controller = controller;
    return Object.freeze({
      owner,
      generation: current.generation,
      signal: controller.signal
    });
  }

  function isCurrent(lease: RequestLease): boolean {
    return lifetime(lease.owner).generation === lease.generation;
  }

  function releaseController(lease: RequestLease) {
    const current = lifetime(lease.owner);
    if (current.controller?.signal === lease.signal) {
      current.controller = null;
    }
  }

  function cancelMany(owners: readonly SignedRequestOwner[]) {
    for (const owner of owners) cancel(owner);
  }

  function cancelAll() {
    cancelMany(SIGNED_REQUEST_OWNERS);
  }

  return {
    begin,
    cancel,
    cancelMany,
    cancelAll,
    isCurrent,
    releaseController
  };
}
