import { useState, useSyncExternalStore } from "react";

import {
  createAnalysisResultController,
  type AnalysisResultController,
  type AnalysisResultControllerState
} from "./analysis-result-controller";

export type AnalysisResultControllerBinding = Readonly<{
  state: AnalysisResultControllerState;
  controller: AnalysisResultController;
}>;

type AnalysisResultInitialState =
  | AnalysisResultControllerState
  | (() => AnalysisResultControllerState);

export function useBoundAnalysisResultController(
  controller: AnalysisResultController
): AnalysisResultControllerBinding {
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.read,
    controller.read
  );
  return { state, controller };
}

export function useAnalysisResultController(
  initial?: AnalysisResultInitialState
): AnalysisResultControllerBinding {
  const [controller] = useState(() =>
    createAnalysisResultController(
      initial === undefined
        ? undefined
        : typeof initial === "function"
          ? initial()
          : initial
    )
  );
  return useBoundAnalysisResultController(controller);
}
