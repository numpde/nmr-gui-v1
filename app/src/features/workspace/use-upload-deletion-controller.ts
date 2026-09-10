import { useState, useSyncExternalStore } from "react";
import { createUploadDeletionController } from "./upload-deletion-controller";

export function useUploadDeletionController() {
  const [controller] = useState(createUploadDeletionController);
  const state = useSyncExternalStore(controller.subscribe, controller.read, controller.read);
  return { state, controller };
}
