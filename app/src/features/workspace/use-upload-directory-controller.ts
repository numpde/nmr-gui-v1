import { useState, useSyncExternalStore } from "react";
import { createUploadDirectoryController } from "./upload-directory-controller";

export function useUploadDirectoryController() {
  const [controller] = useState(createUploadDirectoryController);
  const state = useSyncExternalStore(controller.subscribe, controller.read, controller.read);
  return { state, controller };
}
