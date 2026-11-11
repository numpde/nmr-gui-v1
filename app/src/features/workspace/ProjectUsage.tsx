/** Displays the selected Project’s usage; the controller owns its accepted snapshot. */
import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ProjectUsage as Usage } from "../../api/project-usage";
import { DisclosureButton } from "../../ui/DisclosureButton";
import { DetailCardContent } from "../../ui/DetailCardContent";
import { DetailFactList } from "../../ui/DetailFacts";
import "./project-usage-meter.css";
import { sameProjectRequestScope, type ProjectRequestScope } from "./project-request-scope";
import type { ProjectUsageSource } from "./workspace-view";

const labels = {
  retained_jobs: "Retained Jobs", retained_uploads: "Retained Uploads",
  reserved_upload_bytes: "Reserved Upload bytes", retained_operation_receipts: "Operation receipts",
  memberships: "Memberships", analysis_entitlements: "Analysis access grants"
} satisfies Record<keyof Usage["resources"], string>;

/** Display exact integers with grouping; no quantity passes through Number. */
function quantity(value: string): string {
  return BigInt(value).toLocaleString();
}

export function ProjectUsage({ scope, source, refresh }: Readonly<{
  scope: ProjectRequestScope; source: ProjectUsageSource; refresh: () => void;
}>) {
  const [phase, setPhase] = useState<"closed" | "open" | "closing">("closed");
  const contentId = useId();
  const root = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  const restoreFocus = useRef(false);
  const focusOnOpen = useRef(false);
  const current = useSyncExternalStore(source.subscribe, source.read);
  const state = current.status !== "idle" && sameProjectRequestScope(current.scope, scope) ? current : undefined;
  const usage = state?.usage;
  function scheduleClose() {
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => {
      setPhase("closing");
    }, 60_000);
  }
  function keepOpen() {
    if (phase === "closed") return;
    setPhase("open");
    scheduleClose();
  }
  useEffect(() => () => window.clearTimeout(closeTimer.current), []);
  useEffect(() => {
    if (phase !== "closing") return;
    const delay = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1100;
    const timer = window.setTimeout(() => {
      restoreFocus.current = root.current?.querySelector("section")?.contains(document.activeElement) ?? false;
      setPhase("closed");
    }, delay);
    return () => window.clearTimeout(timer);
  }, [phase]);
  useLayoutEffect(() => {
    const content = root.current?.querySelector("section");
    if (phase === "open" && focusOnOpen.current) {
      focusOnOpen.current = false;
      content?.focus({ preventScroll: true });
    }
    if (phase === "closed" && restoreFocus.current) {
      restoreFocus.current = false;
      if (document.activeElement === document.body || content?.contains(document.activeElement)) {
        root.current?.querySelector("button")?.focus({ preventScroll: true });
      }
    }
  }, [phase]);
  return <div ref={root}>
    {phase === "closed" ? <DisclosureButton label="Usage" contentId={contentId} expanded={false} action="expand"
      onClick={() => {
        focusOnOpen.current = root.current?.querySelector("button") === document.activeElement;
        setPhase("open"); scheduleClose(); refresh();
      }} /> : null}
    <section id={contentId} aria-label="Usage" hidden={phase === "closed"} tabIndex={-1}
      className="project-usage-disclosure" data-state={phase}
      onPointerMove={keepOpen} onWheel={keepOpen} onTouchMove={keepOpen}
      onFocusCapture={keepOpen} onKeyDownCapture={keepOpen} onClickCapture={keepOpen}>
    <DetailCardContent>
      {state?.status === "running" && state.usage === undefined ? <p role="status">Loading usage.</p> : null}
      {state?.status === "error" ? <p role="alert">{state.message}{state.usage === undefined ? "" : " The previous snapshot is still shown."}</p> : null}
      {usage === undefined || phase === "closed" ? null : <>
        <div className="detail-facts-container" aria-busy={state?.status === "running" || undefined}>
          <DetailFactList className="project-usage-meters">
          {Object.entries(labels).map(([key, label]) => {
            const item = usage.resources[key as keyof Usage["resources"]];
            const used = BigInt(item.used);
            const limit = BigInt(item.limit);
            const percent = limit === 0n ? (used === 0n ? 0 : 100) : Number((used >= limit ? limit : used) * 10000n / limit) / 100;
            const status = used > limit ? "Over limit" : limit === 0n ? "No capacity" : undefined;
            return <Fragment key={key}>
              <dt>{label}{status === undefined ? null : ` — ${status}`}</dt>
              <dd><details>
              <summary className="project-usage-meter__control"
                title={`${quantity(item.used)} / ${quantity(item.limit)}`}
                aria-label={`${label}: ${quantity(item.used)} of ${quantity(item.limit)}${status === undefined ? "" : `, ${status}`}`}>
                <span className="project-usage-meter__track" aria-hidden="true">
                  <span className="project-usage-meter__fill" style={{ width: `${percent}%`, minWidth: used > 0n ? "2px" : undefined }} />
                </span>
              </summary>
              <div className="project-usage-meter__value">{quantity(item.used)} / {quantity(item.limit)}</div>
            </details></dd>
            </Fragment>;
          })}
          </DetailFactList>
        </div>
      </>}
    </DetailCardContent>
    </section>
  </div>;
}
