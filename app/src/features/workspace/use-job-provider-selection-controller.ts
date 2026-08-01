import { useState } from "react";

import { usePublishedStateController } from "../../ui/use-published-state";
import {
  createJobProviderSelectionController,
  type JobProviderSelectionController,
  type JobProviderSelectionControllerState
} from "./job-provider-selection-controller";

export type JobProviderSelectionControllerBinding = Readonly<{
  state: JobProviderSelectionControllerState;
  controller: JobProviderSelectionController;
}>;

type JobProviderSelectionInitialState =
  | JobProviderSelectionControllerState
  | (() => JobProviderSelectionControllerState);

export function useBoundJobProviderSelectionController(
  controller: JobProviderSelectionController
): JobProviderSelectionControllerBinding {
  const { state } = usePublishedStateController(controller);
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
