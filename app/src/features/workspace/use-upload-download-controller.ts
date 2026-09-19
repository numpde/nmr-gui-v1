import { useState, useSyncExternalStore } from "react";
import { createUploadDownloadController } from "./upload-download-controller";

export function useUploadDownloadController() {
  const [controller] = useState(createUploadDownloadController);
  const state = useSyncExternalStore(controller.subscribe, controller.read);
  return { state, controller };
}
