import { useCallback, useRef, useState } from "react";

export type PublishedState<State> = Readonly<{
  state: State;
  read: () => State;
  publish: (state: State) => void;
  revise: (revision: (state: State) => State) => State;
}>;

export function usePublishedState<State>(
  initial: State | (() => State)
): PublishedState<State> {
  const [state, setState] = useState<State>(initial);
  const current = useRef(state);
  const read = useCallback(() => current.current, []);
  const publish = useCallback((next: State) => {
    current.current = next;
    setState(next);
  }, []);
  const revise = useCallback((revision: (value: State) => State) => {
    const next = revision(current.current);
    publish(next);
    return next;
  }, [publish]);
  return { state, read, publish, revise };
}
