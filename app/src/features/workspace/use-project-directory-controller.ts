import { useState, useSyncExternalStore } from "react";

import {
  createProjectDirectoryController,
  type ProjectDirectoryController,
  type ProjectDirectoryState
} from "./project-directory-controller";

export type ProjectDirectoryControllerBinding = Readonly<{
  state: ProjectDirectoryState;
  controller: ProjectDirectoryController;
}>;

type ProjectDirectoryInitialState =
  | ProjectDirectoryState
  | (() => ProjectDirectoryState);

export function useBoundProjectDirectoryController(
  controller: ProjectDirectoryController
): ProjectDirectoryControllerBinding {
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.read,
    controller.read
  );
  return { state, controller };
}

export function useProjectDirectoryController(
  initial?: ProjectDirectoryInitialState
): ProjectDirectoryControllerBinding {
  const [controller] = useState(() =>
    createProjectDirectoryController(
      initial === undefined
        ? undefined
        : typeof initial === "function"
          ? initial()
          : initial
    )
  );
  return useBoundProjectDirectoryController(controller);
}
