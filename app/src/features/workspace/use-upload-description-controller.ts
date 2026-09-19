import { useState, useSyncExternalStore } from "react";
import { createUploadDescriptionController } from "./upload-description-controller";

export function useUploadDescriptionController() {
  const [controller] = useState(createUploadDescriptionController);
  const state = useSyncExternalStore(controller.subscribe, controller.read);
  return { state, controller };
}
