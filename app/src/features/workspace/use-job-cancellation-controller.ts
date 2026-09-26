import { useState, useSyncExternalStore } from "react";
import {
  createJobCancellationController,
  type JobCancellationController
} from "./job-cancellation-controller";
import type { JobCancellationState } from "./job-cancellation-state";

export type JobCancellationControllerBinding = Readonly<{
  state: JobCancellationState;
  controller: JobCancellationController;
}>;

type JobCancellationInitialState =
  | JobCancellationState
  | (() => JobCancellationState);

/** Bind one externally owned cancellation controller to React. */
export function useBoundJobCancellationController(
  controller: JobCancellationController
): JobCancellationControllerBinding {
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.read,
    controller.read
  );
  return { state, controller };
}

/** Own one cancellation controller for this component lifetime. */
export function useJobCancellationController(
  initial: JobCancellationInitialState = { status: "idle" }
): JobCancellationControllerBinding {
  const [controller] = useState(() =>
    createJobCancellationController(
      typeof initial === "function" ? initial() : initial
    )
  );
  return useBoundJobCancellationController(controller);
}
