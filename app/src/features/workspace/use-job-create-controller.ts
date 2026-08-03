import { useState, useSyncExternalStore } from "react";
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
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.read,
    controller.read
  );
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
