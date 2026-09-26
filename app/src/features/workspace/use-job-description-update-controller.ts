import { useState, useSyncExternalStore } from "react";
import {
  createJobDescriptionUpdateController,
  type JobDescriptionUpdateController
} from "./job-description-update-controller";
import type { JobDescriptionUpdateState } from "./job-description-update-state";

export type JobDescriptionUpdateControllerBinding = Readonly<{
  state: JobDescriptionUpdateState;
  controller: JobDescriptionUpdateController;
}>;

type JobDescriptionUpdateInitialState =
  | JobDescriptionUpdateState
  | (() => JobDescriptionUpdateState);

/** Bind one externally owned description-update controller to React. */
export function useBoundJobDescriptionUpdateController(
  controller: JobDescriptionUpdateController
): JobDescriptionUpdateControllerBinding {
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.read,
    controller.read
  );
  return { state, controller };
}

/** Own one description-update controller for this component lifetime. */
export function useJobDescriptionUpdateController(
  initial: JobDescriptionUpdateInitialState = { status: "idle" }
): JobDescriptionUpdateControllerBinding {
  const [controller] = useState(() =>
    createJobDescriptionUpdateController(
      typeof initial === "function" ? initial() : initial
    )
  );
  return useBoundJobDescriptionUpdateController(controller);
}
