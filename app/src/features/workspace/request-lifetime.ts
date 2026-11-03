/** Owns per-operation cancellation generations for signed browser requests. */
export const SIGNED_REQUEST_OWNERS = Object.freeze([
  "authentication-verification",
  "project-list",
  "project-usage",
  "upload-list",
  "upload-read",
  "upload-download",
  "upload-description",
  "upload-transfer",
  "upload-deletion",
  "analysis-kind-list",
  "analysis-provider-list",
  "job-list",
  "job-read",
  "job-upload-set-read",
  "job-upload-set-replace",
  "job-provider-selection-read",
  "job-provider-selection-update",
  "job-create-read",
  "job-description-update",
  "job-state-update",
  "job-cancellation",
  "job-deletion",
  "job-create",
  "execution-attempt-list",
  "result-list",
  "result-read"
] as const);

export type SignedRequestOwner = (typeof SIGNED_REQUEST_OWNERS)[number];

const SIGNED_REQUEST_KIND = Object.freeze({
  "authentication-verification": "read",
  "project-list": "read",
  "project-usage": "read",
  "upload-list": "read",
  "upload-read": "read",
  "upload-download": "mutation",
  "upload-description": "mutation",
  "upload-transfer": "mutation",
  "upload-deletion": "mutation",
  "analysis-kind-list": "read",
  "analysis-provider-list": "read",
  "job-list": "read",
  "job-read": "read",
  "job-upload-set-read": "read",
  "job-upload-set-replace": "mutation",
  "job-provider-selection-read": "read",
  "job-provider-selection-update": "mutation",
  "job-create-read": "read",
  "job-description-update": "mutation",
  "job-state-update": "mutation",
  "job-cancellation": "mutation",
  "job-deletion": "mutation",
  "job-create": "mutation",
  "execution-attempt-list": "read",
  "result-list": "read",
  "result-read": "read"
} as const satisfies Readonly<Record<
  SignedRequestOwner,
  "read" | "mutation"
>>);

export type SignedMutationRequestOwner = {
  [Owner in SignedRequestOwner]:
    (typeof SIGNED_REQUEST_KIND)[Owner] extends "mutation" ? Owner : never
}[SignedRequestOwner];
export type SignedReadRequestOwner = Exclude<
  SignedRequestOwner,
  SignedMutationRequestOwner
>;

export function signedRequestOwnerIsMutation(
  owner: SignedRequestOwner
): owner is SignedMutationRequestOwner {
  return SIGNED_REQUEST_KIND[owner] === "mutation";
}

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

  function captureCancellation(owner: SignedRequestOwner): () => void {
    const controller = lifetime(owner).controller;
    return () => {
      if (controller !== null && lifetime(owner).controller === controller) cancel(owner);
    };
  }

  function cancelMany(owners: readonly SignedRequestOwner[], isCurrent?: () => boolean) {
    for (const owner of owners) {
      if (isCurrent !== undefined && !isCurrent()) return;
      cancel(owner);
    }
  }

  function cancelAll() {
    for (const owner of SIGNED_REQUEST_OWNERS) {
      cancel(owner);
    }
  }

  return {
    begin,
    cancel,
    cancelMany,
    cancelAll,
    isCurrent,
    releaseController,
    captureCancellation
  };
}
