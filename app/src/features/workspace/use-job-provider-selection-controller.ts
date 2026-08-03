import { useState, useSyncExternalStore } from "react";
import {
  createJobProviderSelectionController,
  type JobProviderSelectionController,
} from "./job-provider-selection-controller";
import type { JobProviderSelectionState } from "./job-provider-selection-workflow";

export type JobProviderSelectionControllerBinding = Readonly<{
  state: JobProviderSelectionState;
  controller: JobProviderSelectionController;
}>;

type JobProviderSelectionInitialState =
  | JobProviderSelectionState
  | (() => JobProviderSelectionState);

export function useBoundJobProviderSelectionController(
  controller: JobProviderSelectionController
): JobProviderSelectionControllerBinding {
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.read,
    controller.read
  );
  return { state, controller };
}

export function useJobProviderSelectionController(
  initial: JobProviderSelectionInitialState = {
    workflow: { status: "idle" },
    recovery: null
  }
): JobProviderSelectionControllerBinding {
  const [controller] = useState(() =>
    createJobProviderSelectionController(
      typeof initial === "function" ? initial() : initial
    )
  );
  return useBoundJobProviderSelectionController(controller);
}
