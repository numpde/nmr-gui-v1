import { useState, useSyncExternalStore } from "react";

import {
  createAnalysisResultController,
  type AnalysisResultController,
} from "./analysis-result-controller";
import type { AnalysisResultState } from "./analysis-result-state";

export type AnalysisResultControllerBinding = Readonly<{
  state: AnalysisResultState;
  controller: AnalysisResultController;
}>;

type AnalysisResultInitialState =
  | AnalysisResultState
  | (() => AnalysisResultState);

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
