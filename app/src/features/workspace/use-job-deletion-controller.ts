import { useState, useSyncExternalStore } from "react";
import {
  createJobDeletionController,
  type JobDeletionController,
  type JobDeletionState
} from "./job-deletion-controller";

export type JobDeletionControllerBinding = Readonly<{
  state: JobDeletionState;
  controller: JobDeletionController;
}>;

type JobDeletionInitialState = JobDeletionState | (() => JobDeletionState);

export function useBoundJobDeletionController(
  controller: JobDeletionController
): JobDeletionControllerBinding {
  const state = useSyncExternalStore(controller.subscribe, controller.read, controller.read);
  return { state, controller };
}

export function useJobDeletionController(
  initial: JobDeletionInitialState = { status: "idle" }
): JobDeletionControllerBinding {
  const [controller] = useState(() => createJobDeletionController(
    typeof initial === "function" ? initial() : initial
  ));
  return useBoundJobDeletionController(controller);
}
