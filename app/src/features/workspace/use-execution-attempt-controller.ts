import { useState, useSyncExternalStore } from "react";

import {
  createExecutionAttemptController,
  type ExecutionAttemptController
} from "./execution-attempt-controller";
import type { ExecutionAttemptListState } from "./execution-attempt-list-state";

export type ExecutionAttemptControllerBinding = Readonly<{
  state: ExecutionAttemptListState;
  controller: ExecutionAttemptController;
}>;

type ExecutionAttemptInitialState =
  | ExecutionAttemptListState
  | (() => ExecutionAttemptListState);

export function useBoundExecutionAttemptController(
  controller: ExecutionAttemptController
): ExecutionAttemptControllerBinding {
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.read,
    controller.read
  );
  return { state, controller };
}

export function useExecutionAttemptController(
  initial?: ExecutionAttemptInitialState
): ExecutionAttemptControllerBinding {
  const [controller] = useState(() =>
    createExecutionAttemptController(
      initial === undefined
        ? undefined
        : typeof initial === "function"
          ? initial()
          : initial
    )
  );
  return useBoundExecutionAttemptController(controller);
}
