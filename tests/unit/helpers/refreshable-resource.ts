import { afterEach } from "vitest";
import { createRefreshableResource, type RefreshableResource } from "../../../src/features/workspace/refreshable-resource";

const fixtures = new Map<() => void, RefreshableResource>();
export function refreshResource(refresh: () => void): RefreshableResource {
  let resource = fixtures.get(refresh);
  if (resource === undefined) {
    resource = createRefreshableResource({ watchCompletion: "change",
      read: () => ({ scope: { fixture: "resource" }, observation: undefined }),
      subscribe: () => () => {}, refresh
    });
    fixtures.set(refresh, resource);
  }
  return resource;
}
afterEach(() => { fixtures.forEach(resource => resource.dispose()); fixtures.clear(); });
