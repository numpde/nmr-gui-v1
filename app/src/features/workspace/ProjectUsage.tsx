/** Selected-Project disclosure; the controller owns data, while this view owns its refresh session. */
import { Fragment, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ProjectUsage as Usage } from "../../api/project-usage";
import { DisclosureRegion } from "../../ui/DisclosureRegion";
import { InlineDisclosure } from "../../ui/InlineDisclosure";
import { DetailCardContent } from "../../ui/DetailCardContent";
import { DetailCardHeader } from "../../ui/DetailCardHeader";
import { DetailFacts } from "../../ui/DetailFacts";
import { RelativeTime } from "../RelativeTime";
import { createRefreshableResource } from "./refreshable-resource";
import { resourceRecords } from "./resource-observation";
import { ResourceRefreshButton } from "./ResourceRefreshButton";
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

/**
 * @displayWhen The selected Project's Usage disclosure is open.
 * @evidence projectUsage measures retained Project-wide rows and reservations, including pending cleanup; other write limits remain independent.
 */
const USAGE_HELP = "Project-wide usage, including records waiting for cleanup. Other limits can still prevent new work.";

export function ProjectUsage({ scope, controller, refresh, disabled }: Readonly<{
  scope: ProjectRequestScope; controller: ProjectUsageController; refresh: () => void; disabled: boolean;
}>) {
  const [expanded, setExpanded] = useState(false);
  const current = useSyncExternalStore(controller.subscribe, controller.read);
  const state = current.status !== "idle" && sameProjectRequestScope(current.scope, scope) ? current : undefined;
  const usage = state?.usage;
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const [resource] = useState(() => createRefreshableResource({
    subscribe: controller.subscribe,
    read: () => {
      const observed = controller.read();
      return { scope, observation: observed.status !== "idle" && sameProjectRequestScope(observed.scope, scope) && observed.usage !== undefined
        ? resourceRecords(Object.entries(observed.usage.resources), ([key]) => key, true) : undefined };
    },
    refresh: () => refreshRef.current()
  }));
  useEffect(() => () => resource.dispose(), [resource]);
  return <>
    <DetailCardHeader accessory={expanded ? <ResourceRefreshButton resource={resource} label="Refresh usage"
      busy={state?.status === "running"} disabled={disabled || state?.status === "running"} blocked={disabled} /> : undefined}>Usage</DetailCardHeader>
    <DisclosureRegion label="Usage" expanded={expanded} action={expanded ? "collapse" : "expand"}
      onToggle={() => {
        setExpanded(!expanded);
        if (!expanded && (state === undefined || state.usage === undefined)) refresh();
        if (expanded) resource.stop();
    }}>
      <DetailCardContent>
      {state?.status === "running" && state.usage === undefined ? <p role="status">Loading usage.</p> : null}
      {state?.status === "error" ? <p role="alert">{state.message}{state.usage === undefined ? "" : " The previous snapshot is still shown."}</p> : null}
      {usage === undefined ? null : <>
        <p>Measured <RelativeTime timestamp={usage.measured_at} /></p>
        <p>Used / limit</p>
        <DetailFacts>
          {Object.entries(labels).map(([key, label]) => {
            const item = usage.resources[key as keyof Usage["resources"]];
            return <Fragment key={key}>
              <dt>{label}</dt><dd>{quantity(item.used)} / {quantity(item.limit)}</dd>
            </Fragment>;
          })}
        </DetailFacts>
        <p>{USAGE_HELP}</p>
        <DetailCardHeader>Limit sources</DetailCardHeader>
        <InlineDisclosure label="Limit sources">
          <DetailFacts>{Object.entries(labels).map(([key, label]) => <Fragment key={key}>
            <dt>{label}</dt><dd>{usage.resources[key as keyof Usage["resources"]].limit_source === "project_override" ? "Project override" : "Deployment default"}</dd>
          </Fragment>)}</DetailFacts>
        </InlineDisclosure>
      </>}
      </DetailCardContent>
    </DisclosureRegion>
  </>;
}
