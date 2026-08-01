import { useState, useSyncExternalStore } from "react";

import {
  createAnalysisKindController,
  type AnalysisKindController
} from "./analysis-kind-controller";
import type { AnalysisKindDiscoveryState } from "./analysis-kind-discovery-state";

export type AnalysisKindControllerBinding = Readonly<{
  state: AnalysisKindDiscoveryState;
  controller: AnalysisKindController;
}>;

type InitialState = AnalysisKindDiscoveryState | (() => AnalysisKindDiscoveryState);

export function useBoundAnalysisKindController(
  controller: AnalysisKindController
): AnalysisKindControllerBinding {
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.read,
    controller.read
  );
  return { state, controller };
}

export function useAnalysisKindController(
  initial?: InitialState
): AnalysisKindControllerBinding {
  const [controller] = useState(() => createAnalysisKindController(
    initial === undefined
      ? undefined
      : typeof initial === "function"
        ? initial()
        : initial
  ));
  return useBoundAnalysisKindController(controller);
}
