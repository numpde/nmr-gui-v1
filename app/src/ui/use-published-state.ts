import { useState, useSyncExternalStore } from "react";

import {
  createPublishedStateController,
  type PublishedStateController,
  type StateRevision
} from "./published-state-controller";

export type PublishedState<State> = Readonly<{
  state: State;
  read: () => State;
  publish: (state: State) => void;
  revise: (revision: StateRevision<State>) => State;
}>;

/** Bind a headless state authority to the current React render tree. */
export function usePublishedStateController<State>(
  controller: PublishedStateController<State>
): PublishedState<State> {
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.read,
    controller.read
  );
  return {
    state,
    read: controller.read,
    publish: controller.publish,
    revise: controller.revise
  };
}

/** Own one controller for this component lifetime and bind it to React. */
export function usePublishedState<State>(
  initial: State | (() => State)
): PublishedState<State> {
  const [controller] = useState(() =>
    createPublishedStateController(initial)
  );
  return usePublishedStateController(controller);
}
