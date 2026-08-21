import { useState, useSyncExternalStore } from "react";
import {
  createJobStateUpdateController,
  type JobStateUpdateController
} from "./job-state-update-controller";
import type { JobStateUpdateState } from "./job-state-update-workflow";

export type JobStateUpdateControllerBinding = Readonly<{
  state: JobStateUpdateState;
  controller: JobStateUpdateController;
}>;

export function useJobStateUpdateController(): JobStateUpdateControllerBinding {
  const [controller] = useState(() => createJobStateUpdateController());
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.read,
    controller.read
  );
  return { state, controller };
}
