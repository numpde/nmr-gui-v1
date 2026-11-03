import { sameResourceValue } from "./resource-observation";

export type AutomaticEffectBlock = "duplicate" | "expired" | "budget" | "scope-changed";
export type AutomaticEffect = null | string | number | boolean |
  readonly AutomaticEffect[] | Readonly<{ [key: string]: AutomaticEffect }>;
type Scope = Readonly<Record<string, string | number>>;

export type AutomaticEffectChain = Readonly<{
  dispatch: (effect: AutomaticEffect, run: (child: AutomaticEffectChain) => void) => boolean;
}>;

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
  function block(reason: AutomaticEffectBlock): false {
    if (stopped) return false;
    stopped = true;
    reportBlocked(reason);
    return false;
  }
  function check(): boolean {
    if (stopped) return false;
    if (!sameResourceValue(scope, readScope())) return block("scope-changed");
    if (now() >= deadline) return block("expired");
    return true;
  }
  function branch(ancestors: readonly AutomaticEffect[]): AutomaticEffectChain {
    return {
      dispatch(effect, run) {
        if (!check()) return false;
        if (ancestors.some(previous => sameResourceValue(previous, effect))) {
          if (!duplicateReported) {
            duplicateReported = true;
            reportBlocked("duplicate");
          }
          return false;
        }
        if (admitted >= maxEffects) return block("budget");
        admitted += 1;
        run(branch([...ancestors, effect]));
        return true;
      }
    };
  }
  return branch([]);
}
