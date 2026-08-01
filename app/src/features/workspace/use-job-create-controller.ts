import { useState } from "react";

import { usePublishedStateController } from "../../ui/use-published-state";
import {
  createJobCreateController,
  type JobCreateController,
  type JobCreateControllerState
} from "./job-create-controller";

export type JobCreateControllerBinding = Readonly<{
  state: JobCreateControllerState;
  controller: JobCreateController;
}>;

type JobCreateInitialState =
  | JobCreateControllerState
  | (() => JobCreateControllerState);

export function useBoundJobCreateController(
  controller: JobCreateController
): JobCreateControllerBinding {
  const { state } = usePublishedStateController(controller);
  return { state, controller };
}

export function useJobCreateController(
  initial?: JobCreateInitialState
): JobCreateControllerBinding {
  const [controller] = useState(() =>
    createJobCreateController(
      initial === undefined
        ? undefined
        : typeof initial === "function"
          ? initial()
          : initial
    )
  );
  return useBoundJobCreateController(controller);
}
