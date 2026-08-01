export type StateRevision<State> = (state: State) => State;

export type PublishedStateController<State> = Readonly<{
  read: () => State;
  publish: (state: State) => void;
  revise: (revision: StateRevision<State>) => State;
  subscribe: (listener: () => void) => () => void;
}>;

/**
 * Own one synchronously readable state cell outside React.
 *
 * Command handlers can read and revise the current snapshot immediately, while
 * React and other observers subscribe through the same authority. Publishing an
 * identical snapshot is inert, matching React state update semantics.
 */
export function createPublishedStateController<State>(
  initial: State | (() => State)
): PublishedStateController<State> {
  let current = typeof initial === "function"
    ? (initial as () => State)()
    : initial;
  const listeners = new Set<() => void>();

  const read = () => current;

  const publish = (next: State) => {
    if (Object.is(current, next)) return;
    current = next;
    for (const listener of [...listeners]) {
      listener();
    }
  };

  const revise = (revision: StateRevision<State>) => {
    const next = revision(current);
    publish(next);
    return next;
  };

  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return Object.freeze({ read, publish, revise, subscribe });
}
