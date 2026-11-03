import type { JobRequestScope } from "../job-request-scope";
import { sameJobRequestScope } from "../job-request-scope";
import type { SelectedJob } from "../selected-job-state";
import type { AutomaticEffect, AutomaticEffectChain } from "../automatic-effect-chain";

export type SelectedJobLoadState = {
  generation: number;
  settlement: Promise<void>;
};

export type SelectedJobLoadPorts = Readonly<{
  state: SelectedJobLoadState;
  chain?: AutomaticEffectChain;
  publishPendingScope: (scope: JobRequestScope | undefined) => void;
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

export function startSelectedJobLoad(ports: SelectedJobLoadPorts): void {
  const generation = ports.state.generation + 1;
  ports.state.generation = generation;
  const scope = ports.readCurrentJobScope();
  ports.publishPendingScope(scope);
  if (scope === undefined) return;
  const run = ports.state.settlement.then(async () => {
    try {
      if (!loadIsCurrent(ports, scope, generation)) return;
      await loadSelectedJob(ports, scope, generation);
    } finally {
      if (ports.state.generation === generation) {
        ports.publishPendingScope(undefined);
      }
    }
  });
  ports.state.settlement = run;
  void run;
}

export function registerSelectedJobReadSettlement(
  state: SelectedJobLoadState,
  settlement: Promise<void>
): void {
  state.settlement = settlement;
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
  await ports.refreshProviderSelection();
  if (!loadIsCurrent(ports, scope, generation)) return;
  await ports.refreshUploadSelection();
  if (!loadIsCurrent(ports, scope, generation)) return;
  await ports.refreshAttempts();
  if (!loadIsCurrent(ports, scope, generation)) return;
  await ports.refreshResults();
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
