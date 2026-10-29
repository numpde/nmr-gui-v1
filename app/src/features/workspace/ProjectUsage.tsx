/** Displays the selected Project’s usage; the controller owns its accepted snapshot. */
import { Fragment, useEffect, useState, useSyncExternalStore } from "react";
import type { ProjectUsage as Usage } from "../../api/project-usage";
import { DisclosureRegion } from "../../ui/DisclosureRegion";
import { DetailCardContent } from "../../ui/DetailCardContent";
import { DetailFacts } from "../../ui/DetailFacts";
import { sameProjectRequestScope, type ProjectRequestScope } from "./project-request-scope";
import type { ProjectUsageController } from "./project-usage-controller";

const labels = {
  retained_jobs: "Retained Jobs", retained_uploads: "Retained Uploads",
  reserved_upload_bytes: "Reserved Upload bytes", retained_operation_receipts: "Operation receipts",
  memberships: "Memberships", analysis_entitlements: "Analysis access grants"
} satisfies Record<keyof Usage["resources"], string>;

/** Display exact integers with grouping; no quantity passes through Number. */
function quantity(value: string): string {
  return BigInt(value).toLocaleString();
}

export function ProjectUsage({ scope, controller, refresh }: Readonly<{
  scope: ProjectRequestScope; controller: ProjectUsageController; refresh: () => void;
}>) {
  const [expanded, setExpanded] = useState(false);
  const current = useSyncExternalStore(controller.subscribe, controller.read);
  const state = current.status !== "idle" && sameProjectRequestScope(current.scope, scope) ? current : undefined;
  const usage = state?.usage;
  useEffect(() => {
    if (!expanded) return;
    const timer = window.setTimeout(() => setExpanded(false), 60_000);
    return () => window.clearTimeout(timer);
  }, [expanded]);
  return <DisclosureRegion label="Usage" expanded={expanded} action={expanded ? "collapse" : "expand"}
    onToggle={() => {
      setExpanded(!expanded);
      if (!expanded) refresh();
    }}>
    <DetailCardContent>
      {state?.status === "running" && state.usage === undefined ? <p role="status">Loading usage.</p> : null}
      {state?.status === "error" ? <p role="alert">{state.message}{state.usage === undefined ? "" : " The previous snapshot is still shown."}</p> : null}
      {usage === undefined ? null : <>
        <DetailFacts busy={state?.status === "running"}>
          {Object.entries(labels).map(([key, label]) => {
            const item = usage.resources[key as keyof Usage["resources"]];
            return <Fragment key={key}>
              <dt>{label}</dt><dd>{quantity(item.used)} / {quantity(item.limit)}</dd>
            </Fragment>;
          })}
        </DetailFacts>
      </>}
    </DetailCardContent>
  </DisclosureRegion>;
}
