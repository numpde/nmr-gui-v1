import { describe, expect, it, vi } from "vitest";

import {
  createPublishedStateController
} from "../../../src/ui/published-state-controller";

describe("published state controller", () => {
  it("publishes the current snapshot before notifying observers", () => {
    const controller = createPublishedStateController(0);
    const observed: number[] = [];
    const unsubscribe = controller.subscribe(() => {
      observed.push(controller.read());
    });

    controller.publish(1);
    expect(controller.revise((value) => value + 1)).toBe(2);

    expect(controller.read()).toBe(2);
    expect(observed).toEqual([1, 2]);

    unsubscribe();
    controller.publish(3);
    expect(observed).toEqual([1, 2]);
  });

  it("keeps publishing an identical snapshot inert", () => {
    const state = Object.freeze({ value: 1 });
    const controller = createPublishedStateController(state);
    const observer = vi.fn();
    controller.subscribe(observer);

    controller.publish(state);
    expect(controller.revise((current) => current)).toBe(state);

    expect(controller.read()).toBe(state);
    expect(observer).not.toHaveBeenCalled();
  });

  it("constructs lazy initial state exactly once", () => {
    const createInitial = vi.fn(() => ({ value: 1 }));
    const controller = createPublishedStateController(createInitial);

    expect(controller.read()).toEqual({ value: 1 });
    expect(controller.read()).toEqual({ value: 1 });
    expect(createInitial).toHaveBeenCalledOnce();
  });
});
