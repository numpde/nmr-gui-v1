import type { SelectedJobManualReadStatus } from "./workspace-view";

export type SelectedJobManualReadAction = Readonly<{
  blocked: boolean;
  busy: boolean;
}>;

type SelectedJobListReadModel = Readonly<{
  header: SelectedJobManualReadAction;
  body:
    | Readonly<{ kind: "idle" }>
    | Readonly<{
        kind: "content";
        failure: Readonly<{ disabled: boolean }> | null;
        continuation: Readonly<{ state: "ready" | "busy" }> | null;
      }>;
}>;

export function selectedJobManualReadAction(
  status: SelectedJobManualReadStatus,
  local: SelectedJobManualReadAction
): SelectedJobManualReadAction {
  const busy = local.busy || status === "automatic-loading";
  return {
    blocked: busy || local.blocked || status !== "ready",
    busy
  };
}

export function selectedJobListReadActions(
  status: SelectedJobManualReadStatus,
  model: SelectedJobListReadModel
): Readonly<{
  refresh: SelectedJobManualReadAction;
  failure: SelectedJobManualReadAction | null;
  continuation: SelectedJobManualReadAction | null;
}> {
  return {
    refresh: selectedJobManualReadAction(status, model.header),
    failure: model.body.kind === "content" && model.body.failure !== null
      ? selectedJobManualReadAction(status, {
          blocked: model.body.failure.disabled,
          busy: false
        })
      : null,
    continuation:
      model.body.kind === "content" && model.body.continuation !== null
        ? selectedJobManualReadAction(status, {
            blocked: false,
            busy: model.body.continuation.state === "busy"
          })
        : null
  };
}
