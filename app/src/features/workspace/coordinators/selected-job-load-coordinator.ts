import type { JobRequestScope } from "../job-request-scope";
import { sameJobRequestScope } from "../job-request-scope";
import type { SelectedJob } from "../selected-job-state";
import type { AutomaticEffect, AutomaticEffectChain } from "../automatic-effect-chain";

export type SelectedJobLoadState = {
  generation: number;
};

export type SelectedJobLoadPorts = Readonly<{
  state: SelectedJobLoadState;
  chain?: AutomaticEffectChain;
  candidate: SelectedJob | null;
  readCurrentJobScope: () => JobRequestScope | undefined;
  readDetails: (candidate: SelectedJob, chain?: AutomaticEffectChain) => Promise<void>;
  refreshProviderSelection: () => Promise<void>;
  refreshUploadSelection: () => Promise<void>;
  refreshAttempts: () => Promise<void>;
  refreshResults: () => Promise<void>;
}>;

export function selectedJobLoadEffect(scope: JobRequestScope, candidate: SelectedJob | null): AutomaticEffect {
  return ["selected-job-load", scope.jobRef, candidate?.observation ?? null, candidate?.snapshot ?? null];
}

/** Starts the current selection independently of transports left by older loads. */
export async function startSelectedJobLoad(ports: SelectedJobLoadPorts): Promise<void> {
  const generation = ++ports.state.generation;
  const scope = ports.readCurrentJobScope();
  if (scope === undefined) return;
  await loadSelectedJob(ports, scope, generation);
}

async function loadSelectedJob(
  ports: SelectedJobLoadPorts,
  scope: JobRequestScope,
  generation: number
): Promise<void> {
  if (ports.candidate !== null) {
    await ports.readDetails(ports.candidate, ports.chain);
    if (!loadIsCurrent(ports, scope, generation)) return;
  }
  // Only authoritative details are a prerequisite. Each sibling owns admission
  // and response acceptance; a slow transport must not hold the others back.
  await Promise.all([
    ports.refreshProviderSelection,
    ports.refreshUploadSelection,
    ports.refreshAttempts,
    ports.refreshResults
  ].map(async (refresh) => {
    if (loadIsCurrent(ports, scope, generation)) await refresh();
  }));
}

function loadIsCurrent(
  ports: SelectedJobLoadPorts,
  scope: JobRequestScope,
  generation: number
): boolean {
  const currentScope = ports.readCurrentJobScope();
  return ports.state.generation === generation &&
    currentScope !== undefined &&
    sameJobRequestScope(currentScope, scope);
}
