import { useState, useSyncExternalStore } from "react";
import { createJobUploadSetController } from "./job-upload-set-controller";

export function useJobUploadSetController() {
  const [controller] = useState(createJobUploadSetController);
  const state = useSyncExternalStore(controller.subscribe, controller.read, controller.read);
  return { state, controller };
}
