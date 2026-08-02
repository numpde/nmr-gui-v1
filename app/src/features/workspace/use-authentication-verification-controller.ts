import { useState, useSyncExternalStore } from "react";

import {
  createAuthenticationVerificationController,
  type AuthenticationVerificationController
} from "./authentication-verification-controller";
import type {
  AuthenticationVerificationState
} from "./authentication-verification-state";

export type AuthenticationVerificationControllerBinding = Readonly<{
  state: AuthenticationVerificationState;
  controller: AuthenticationVerificationController;
}>;

type AuthenticationVerificationInitialState =
  | AuthenticationVerificationState
  | (() => AuthenticationVerificationState);

export function useBoundAuthenticationVerificationController(
  controller: AuthenticationVerificationController
): AuthenticationVerificationControllerBinding {
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.read,
    controller.read
  );
  return { state, controller };
}

export function useAuthenticationVerificationController(
  initial?: AuthenticationVerificationInitialState
): AuthenticationVerificationControllerBinding {
  const [controller] = useState(() =>
    createAuthenticationVerificationController(
      initial === undefined
        ? undefined
        : typeof initial === "function"
          ? initial()
          : initial
    )
  );
  return useBoundAuthenticationVerificationController(controller);
}
