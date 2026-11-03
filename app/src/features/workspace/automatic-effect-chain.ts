import { sameResourceValue } from "./resource-observation";

export type AutomaticEffectBlock = "duplicate" | "expired" | "budget" | "scope-changed";
export type AutomaticEffect = null | string | number | boolean |
  readonly AutomaticEffect[] | Readonly<{ [key: string]: AutomaticEffect }>;
type Scope = Readonly<Record<string, string | number>>;

export type AutomaticEffectChain = Readonly<{
  scopeIsCurrent: () => boolean;
  narrow: (isCurrent: () => boolean) => AutomaticEffectChain;
  dispatch: (effect: AutomaticEffect, run: (child: AutomaticEffectChain) => void) => boolean;
  dispatchRequired: (effect: AutomaticEffect, run: (child: AutomaticEffectChain) => void) => boolean;
}>;

export function jobListEffect(projectRef: string): AutomaticEffect {
  return ["job-list", projectRef];
}

/** Blocks new re-triggers while allowing an already admitted effect to finish. */
export function createAutomaticEffectChain({ scope, readScope, reportBlocked, now = () => performance.now(), maxEffects = 32 }: Readonly<{
  scope: Scope;
  readScope: () => Scope | undefined;
  reportBlocked: (reason: AutomaticEffectBlock) => void;
  now?: () => number;
  maxEffects?: number;
}>): AutomaticEffectChain {
  const deadline = now() + 60_000;
  let admitted = 0;
  let stopped = false;
  let duplicateReported = false;
  let expiryReported = false;
  let staleBranchReported = false;
  function block(reason: AutomaticEffectBlock): false {
    if (stopped) return false;
    stopped = true;
    reportBlocked(reason);
    return false;
  }
  function check(guards: readonly (() => boolean)[]): boolean {
    if (stopped) return false;
    if (!sameResourceValue(scope, readScope())) return block("scope-changed");
    if (!guards.every(guard => guard())) {
      if (!staleBranchReported) { staleBranchReported = true; reportBlocked("scope-changed"); }
      return false;
    }
    return true;
  }
  function branch(ancestors: readonly AutomaticEffect[], guards: readonly (() => boolean)[]): AutomaticEffectChain {
    const scopeIsCurrent = () => sameResourceValue(scope, readScope()) && guards.every(guard => guard());
    function dispatch(effect: AutomaticEffect, run: (child: AutomaticEffectChain) => void, required: boolean): boolean {
      if (!check(guards)) return false;
      if (ancestors.some(previous => sameResourceValue(previous, effect))) {
        if (!duplicateReported) {
          duplicateReported = true;
          reportBlocked("duplicate");
        }
        return false;
      }
      if (admitted >= maxEffects) return block("budget");
      if (!required && now() >= deadline) {
        if (!expiryReported) { expiryReported = true; reportBlocked("expired"); }
        return false;
      }
      admitted += 1;
      run(branch([...ancestors, effect], guards));
      return true;
    }
    return {
      scopeIsCurrent,
      narrow: isCurrent => branch(ancestors, [...guards, isCurrent]),
      dispatch: (effect, run) => dispatch(effect, run, false),
      dispatchRequired: (effect, run) => dispatch(effect, run, true)
    };
  }
  return branch([], []);
}
