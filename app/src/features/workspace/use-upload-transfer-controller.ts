import { useState, useSyncExternalStore } from "react";
import { createUploadTransferController } from "./upload-transfer-controller";

export function useUploadTransferController() {
  const [controller] = useState(createUploadTransferController);
  const state = useSyncExternalStore(controller.subscribe, controller.read, controller.read);
  return { state, controller };
}
