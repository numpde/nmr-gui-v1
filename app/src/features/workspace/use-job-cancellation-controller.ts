import { useState } from "react";

import { usePublishedStateController } from "../../ui/use-published-state";
import {
  createJobCancellationController,
  type JobCancellationController,
  type JobCancellationState
} from "./job-cancellation-controller";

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
  const { state } = usePublishedStateController(controller);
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
