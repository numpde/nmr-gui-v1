import { useState, useSyncExternalStore } from "react";

import {
  createJobDirectoryController,
  type JobDirectoryController,
  type JobDirectoryState
} from "./job-directory-controller";

export type JobDirectoryControllerBinding = Readonly<{
  state: JobDirectoryState;
  controller: JobDirectoryController;
}>;

type JobDirectoryInitialState =
  | JobDirectoryState
  | (() => JobDirectoryState);

export function useBoundJobDirectoryController(
  controller: JobDirectoryController
): JobDirectoryControllerBinding {
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.read,
    controller.read
  );
  return { state, controller };
}

export function useJobDirectoryController(
  initial?: JobDirectoryInitialState
): JobDirectoryControllerBinding {
  const [controller] = useState(() =>
    createJobDirectoryController(
      initial === undefined
        ? undefined
        : typeof initial === "function"
          ? initial()
          : initial
    )
  );
  return useBoundJobDirectoryController(controller);
}
