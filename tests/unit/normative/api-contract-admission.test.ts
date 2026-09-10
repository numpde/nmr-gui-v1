import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.doUnmock("../../../src/api/public-contract-source");
  vi.resetModules();
});

it(
  "admits both application import graphs without runtime recovery",
  async () => {
    const [application, browserComposition] = await Promise.all([
      import("../../../src/bootstrap"),
      import("../../../src/features/workspace/browser-workspace-ports")
    ]);

    expect(application.mountApplication).toBeTypeOf("function");
    expect(browserComposition.BROWSER_WORKSPACE_PORTS).toBeTypeOf("object");
  },
  // Static graph admission can exceed 30 seconds on supported one-core hosts.
  60_000,
);

it.each(["open-default", "missing-default", "required-state"])(
  "rejects %s because GUI creation omits state",
  async (drift) => {
    vi.doMock("../../../src/api/public-contract-source", async (importOriginal) => {
      const original = await importOriginal<
        typeof import("../../../src/api/public-contract-source")
      >();
      const snapshot = original.clonePublicApiContractSnapshot();
      const components = snapshot.components as Record<string, unknown>;
      const schemas = components.schemas as Record<"JobCreateRequestV1", Record<string, unknown>>;
      const request = schemas.JobCreateRequestV1;
      const properties = request.properties as Record<"state", Record<string, unknown>>;
      if (drift === "open-default") properties.state.default = "open";
      if (drift === "missing-default") delete properties.state.default;
      if (drift === "required-state") {
        (request.required as string[]).push("state");
      }
      return {
        ...original,
        PUBLIC_CONTRACT_SOURCE: original.createPublicContractSource(snapshot)
      };
    });

    await expect(import("../../../src/api/contract")).rejects.toThrow(
      "API contract job-create schemas must keep the reviewed closed shapes."
    );
  }
);
