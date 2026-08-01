import { useState, useSyncExternalStore } from "react";

import {
  createCredentialSessionController,
  type CredentialSessionController,
  type CredentialSessionState
} from "./credential-session-controller";

export type CredentialSessionControllerBinding = Readonly<{
  state: CredentialSessionState;
  controller: CredentialSessionController;
}>;

type CredentialSessionInitialState =
  | CredentialSessionState
  | (() => CredentialSessionState);

export function useBoundCredentialSessionController(
  controller: CredentialSessionController
): CredentialSessionControllerBinding {
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.read,
    controller.read
  );
  return { state, controller };
}

export function useCredentialSessionController(
  initial?: CredentialSessionInitialState
): CredentialSessionControllerBinding {
  const [controller] = useState(() =>
    createCredentialSessionController(
      initial === undefined
        ? undefined
        : typeof initial === "function"
          ? initial()
          : initial
    )
  );
  return useBoundCredentialSessionController(controller);
}
