import { useState, useSyncExternalStore } from "react";
import { createSelectedUploadController } from "./selected-upload-controller";

export function useSelectedUploadController() {
  const [controller] = useState(createSelectedUploadController);
  const state = useSyncExternalStore(controller.subscribe, controller.read);
  return { state, controller };
}
