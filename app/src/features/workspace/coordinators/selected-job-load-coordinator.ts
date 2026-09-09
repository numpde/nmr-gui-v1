import type { JobRequestScope } from "../job-request-scope";
import { sameJobRequestScope } from "../job-request-scope";
import type { SelectedJob } from "../selected-job-state";

export type SelectedJobLoadState = {
  generation: number;
  settlement: Promise<void>;
};

export type SelectedJobLoadPorts = Readonly<{
  state: SelectedJobLoadState;
  publishPendingScope: (scope: JobRequestScope | undefined) => void;
  candidate: SelectedJob | null;
  readCurrentJobScope: () => JobRequestScope | undefined;
  readDetails: (candidate: SelectedJob) => Promise<void>;
  refreshProviderSelection: () => Promise<void>;
  refreshUploadSelection: () => Promise<void>;
  refreshAttempts: () => Promise<void>;
  refreshResults: () => Promise<void>;
}>;

export function startSelectedJobLoad(ports: SelectedJobLoadPorts): void {
  const generation = ports.state.generation + 1;
  ports.state.generation = generation;
  const scope = ports.readCurrentJobScope();
  ports.publishPendingScope(scope);
  if (scope === undefined) return;
  const run = ports.state.settlement.then(async () => {
    if (!loadIsCurrent(ports, scope, generation)) return;
    try {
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
    await ports.readDetails(ports.candidate);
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
