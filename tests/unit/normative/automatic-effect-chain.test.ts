import { describe, expect, it, vi } from "vitest";
import { createAutomaticEffectChain, type AutomaticEffectChain } from "../../../src/features/workspace/automatic-effect-chain";

const scope = { apiOrigin: "https://api.example.test", principalRef: "principal:one", projectRef: "project:one", credentialRevision: 1 };

describe("automatic effect chains", () => {
  it("retains a narrower Job authority through asynchronous descendants", async () => {
    let job = "a";
    const blocked = vi.fn();
    const chain = createAutomaticEffectChain({ scope, readScope: () => scope, now: () => 0, reportBlocked: blocked });
    const narrowed = chain.narrow(() => job === "a");
    const later = vi.fn();
    narrowed.dispatch("read", child => {
      job = "b";
      void Promise.resolve().then(() => child.dispatch("later", later));
    });
    await Promise.resolve();
    expect(later).not.toHaveBeenCalled();
    expect(blocked).toHaveBeenCalledWith("scope-changed");
  });

  it("does not let a stale narrowed branch stop a valid sibling", () => {
    const blocked = vi.fn();
    const chain = createAutomaticEffectChain({ scope, readScope: () => scope, now: () => 0, reportBlocked: blocked });
    const valid = vi.fn();
    chain.narrow(() => false).dispatch("old", vi.fn());
    chain.dispatch("valid", valid);
    expect(valid).toHaveBeenCalledOnce();
    expect(blocked).toHaveBeenCalledWith("scope-changed");
  });

  it("allows independent branches to converge without suppressing a later sibling", () => {
    const blocked = vi.fn();
    const chain = createAutomaticEffectChain({ scope, readScope: () => scope, now: () => 0, reportBlocked: blocked });
    const calls: string[] = [];
    chain.dispatch("a", branch => {
      branch.dispatch("b", fromB => fromB.dispatch("c", () => calls.push("c")));
      branch.dispatch("c", () => calls.push("c"));
      branch.dispatch("d", () => calls.push("d"));
    });
    expect(calls).toEqual(["c", "c", "d"]);
    expect(blocked).not.toHaveBeenCalled();
  });

  it("blocks a cyclic branch without suppressing an independent sibling", () => {
    const blocked = vi.fn();
    const chain = createAutomaticEffectChain({ scope, readScope: () => scope, now: () => 0, reportBlocked: blocked });
    const calls: string[] = [];
    chain.dispatch("a", branch => {
      branch.dispatch("b", fromB => fromB.dispatch("b", () => calls.push("repeated")));
      branch.dispatch("c", () => calls.push("c"));
    });
    expect(calls).toEqual(["c"]);
    expect(blocked).toHaveBeenCalledWith("duplicate");
  });

  it("reports repeated cyclic callbacks only once per chain", () => {
    const blocked = vi.fn();
    const chain = createAutomaticEffectChain({ scope, readScope: () => scope, now: () => 0, reportBlocked: blocked });
    const rejected = vi.fn();
    chain.dispatch("a", child => {
      child.dispatch("a", rejected);
      child.dispatch("a", rejected);
    });
    expect(rejected).not.toHaveBeenCalled();
    expect(blocked).toHaveBeenCalledOnce();
  });

  it("does not report a second time when reporting synchronously re-enters the branch", () => {
    const effect = vi.fn();
    let branch!: AutomaticEffectChain;
    const reportBlocked = vi.fn(() => branch.dispatch("a", effect));
    const chain = createAutomaticEffectChain({ scope, readScope: () => scope, now: () => 0, reportBlocked });
    chain.dispatch("a", child => { branch = child; child.dispatch("a", effect); });
    expect(reportBlocked).toHaveBeenCalledOnce();
    expect(effect).not.toHaveBeenCalled();
  });

  it("allows an independent effect started while reporting a blocked branch", () => {
    const effect = vi.fn();
    const chain = createAutomaticEffectChain({ scope, readScope: () => scope, now: () => 0,
      reportBlocked: () => chain.dispatch("independent", effect) });
    chain.dispatch("a", child => child.dispatch("a", () => {}));
    expect(effect).toHaveBeenCalledOnce();
  });

  it("breaks a synchronous A to B to A loop before redispatch", () => {
    const blocked = vi.fn();
    const chain = createAutomaticEffectChain({ scope, readScope: () => scope, now: () => 0, reportBlocked: blocked });
    const effect = vi.fn();
    chain.dispatch("a", a => a.dispatch("b", b => b.dispatch("a", effect)));
    expect(effect).not.toHaveBeenCalled();
    expect(blocked).toHaveBeenCalledWith("duplicate");
  });

  it("bounds every directed feedback graph on three effects", () => {
    for (let graph = 0; graph < 1 << 9; graph += 1) {
      const chain = createAutomaticEffectChain({ scope, readScope: () => scope, now: () => 0, reportBlocked: () => {} });
      const visited: number[] = [];
      const expected: number[] = [];
      const enumerate = (node: number, path: readonly number[]): void => {
        if (path.includes(node)) return;
        expected.push(node);
        for (let next = 0; next < 3; next += 1) {
          if ((graph & (1 << (node * 3 + next))) !== 0) enumerate(next, [...path, node]);
        }
      };
      enumerate(0, []);
      const dispatch = (branch: typeof chain, node: number, path: readonly number[]): void => {
        branch.dispatch(node, child => {
          expect(path, `graph ${graph}`).not.toContain(node);
          visited.push(node);
          for (let next = 0; next < 3; next += 1) {
            if ((graph & (1 << (node * 3 + next))) !== 0) dispatch(child, next, [...path, node]);
          }
        });
      };
      dispatch(chain, 0, []);
      expect(visited.length, `graph ${graph}`).toBeGreaterThanOrEqual(1);
      expect(visited.length, `graph ${graph}`).toBeLessThanOrEqual(32);
      expect(visited, `graph ${graph}`).toEqual(expected);
    }
  });

  it("breaks asynchronous feedback without any API calls", async () => {
    const blocked = vi.fn();
    const chain = createAutomaticEffectChain({ scope, readScope: () => scope, now: () => 0, reportBlocked: blocked });
    const calls: string[] = [];
    chain.dispatch("a", a => {
      calls.push("a");
      void Promise.resolve().then(() => a.dispatch("b", b => {
        calls.push("b");
        void Promise.resolve().then(() => b.dispatch("a", () => calls.push("a")));
      }));
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toEqual(["a", "b"]);
    expect(blocked).toHaveBeenCalledWith("duplicate");
  });

  it("does not let a delayed re-trigger extend the original deadline", () => {
    vi.useFakeTimers();
    try {
      let now = 0;
      const blocked = vi.fn();
      const effect = vi.fn();
      const chain = createAutomaticEffectChain({ scope, readScope: () => scope, now: () => now, reportBlocked: blocked });
      chain.dispatch("a", child => {
        setTimeout(() => {
          now = 59_999;
          child.dispatch("b", later => {
            setTimeout(() => {
              now = 60_000;
              later.dispatch("c", effect);
            }, 1);
          });
        }, 59_999);
      });
      vi.advanceTimersByTime(60_000);
      expect(effect).not.toHaveBeenCalled();
      expect(blocked).toHaveBeenCalledWith("expired");
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("recognizes equivalent effect data despite property order", () => {
    const blocked = vi.fn();
    const chain = createAutomaticEffectChain({ scope, readScope: () => scope, now: () => 0, reportBlocked: blocked });
    const effect = vi.fn();
    chain.dispatch(["load", { id: "job:one", state: "open" }], child =>
      child.dispatch(["load", { state: "open", id: "job:one" }], effect));
    expect(effect).not.toHaveBeenCalled();
    expect(blocked).toHaveBeenCalledWith("duplicate");
  });

  it("retains its fixed deadline across async follow-ups and permits a new action", async () => {
    let now = 0;
    const blocked = vi.fn();
    const makeChain = () => createAutomaticEffectChain({ scope, readScope: () => scope, now: () => now, reportBlocked: blocked });
    const first = makeChain();
    const effect = vi.fn();
    first.dispatch("a", effect);
    now = 60_000;
    await Promise.resolve();
    first.dispatch("b", effect);
    expect(blocked).toHaveBeenCalledWith("expired");
    makeChain().dispatch("a", effect);
    expect(effect).toHaveBeenCalledTimes(2);
  });

  it("allows a required first effect after the window while still blocking feedback", () => {
    let now = 0;
    const blocked = vi.fn();
    const chain = createAutomaticEffectChain({ scope, readScope: () => scope, now: () => now, reportBlocked: blocked });
    const firstLoad = vi.fn();
    const repeated = vi.fn();
    chain.dispatch("job-list", list => {
      now = 60_000;
      list.dispatchRequired("selected-job", job => {
        firstLoad();
        job.dispatchRequired("job-list", repeated);
      });
    });
    expect(firstLoad).toHaveBeenCalledOnce();
    expect(repeated).not.toHaveBeenCalled();
    expect(blocked).toHaveBeenCalledWith("duplicate");
  });

  it("rejects old scope and bounds the number of distinct automatic effects", () => {
    let current = scope;
    const blocked = vi.fn();
    const chain = createAutomaticEffectChain({ scope, readScope: () => current, now: () => 0, reportBlocked: blocked, maxEffects: 2 });
    const effect = vi.fn();
    chain.dispatch("a", effect);
    chain.dispatch("b", effect);
    chain.dispatch("c", effect);
    expect(blocked).toHaveBeenCalledWith("budget");
    const otherChain = createAutomaticEffectChain({ scope, readScope: () => current, now: () => 0, reportBlocked: blocked });
    current = { ...scope, projectRef: "project:other" };
    otherChain.dispatch("d", effect);
    expect(blocked).toHaveBeenCalledWith("scope-changed");
    expect(effect).toHaveBeenCalledTimes(2);
  });

  it("blocks a repeated descendant without stopping another branch", () => {
    const chain = createAutomaticEffectChain({ scope, readScope: () => scope, now: () => 0, reportBlocked: vi.fn() });
    const effect = vi.fn();
    chain.dispatch("a", child => { effect(); child.dispatch("a", effect); });
    chain.dispatch("b", effect);
    expect(effect).toHaveBeenCalledTimes(2);
  });
});
