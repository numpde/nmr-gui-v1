import { useState, useSyncExternalStore } from "react";

import type {
  DeveloperRequestHistoryEntry
} from "../../diagnostics/developer-request-ledger";
import type { DeveloperSnapshot } from "./developer-request-evidence";
import {
  createSignedRequestRuntime,
  type SignedRequestRuntime
} from "./signed-request-runtime";

export type SignedRequestRuntimeBinding = Readonly<{
  history: readonly DeveloperRequestHistoryEntry<DeveloperSnapshot>[];
  runtime: SignedRequestRuntime;
}>;

export function useBoundSignedRequestRuntime(
  runtime: SignedRequestRuntime
): SignedRequestRuntimeBinding {
  const history = useSyncExternalStore(
    runtime.subscribe,
    runtime.readHistory,
    runtime.readHistory
  );
  return { history, runtime };
}

export function useSignedRequestRuntime(
  minimumReadDurationMs = 0
): SignedRequestRuntimeBinding {
  const [runtime] = useState(() => createSignedRequestRuntime(
    undefined,
    minimumReadDurationMs
  ));
  return useBoundSignedRequestRuntime(runtime);
}
