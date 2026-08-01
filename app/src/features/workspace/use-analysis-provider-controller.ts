import { useState, useSyncExternalStore } from "react";

import {
  createAnalysisProviderController,
  type AnalysisProviderController
} from "./analysis-provider-controller";
import type { AnalysisProviderDiscoveryState } from "./analysis-provider-discovery-state";

export type AnalysisProviderControllerBinding = Readonly<{
  state: AnalysisProviderDiscoveryState;
  controller: AnalysisProviderController;
}>;

type InitialState =
  | AnalysisProviderDiscoveryState
  | (() => AnalysisProviderDiscoveryState);

export function useBoundAnalysisProviderController(
  controller: AnalysisProviderController
): AnalysisProviderControllerBinding {
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.read,
    controller.read
  );
  return { state, controller };
}

export function useAnalysisProviderController(
  initial?: InitialState
): AnalysisProviderControllerBinding {
  const [controller] = useState(() => createAnalysisProviderController(
    initial === undefined
      ? undefined
      : typeof initial === "function"
        ? initial()
        : initial
  ));
  return useBoundAnalysisProviderController(controller);
}
