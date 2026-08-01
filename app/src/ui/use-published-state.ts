import { useState, useSyncExternalStore } from "react";

import {
  createPublishedStateController,
  type StateRevision
} from "./published-state-controller";

export type PublishedState<State> = Readonly<{
  state: State;
  read: () => State;
  publish: (state: State) => void;
  revise: (revision: StateRevision<State>) => State;
}>;

/** Bind one headless state authority to the current React component lifetime. */
export function usePublishedState<State>(
  initial: State | (() => State)
): PublishedState<State> {
  const [controller] = useState(() =>
    createPublishedStateController(initial)
  );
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
