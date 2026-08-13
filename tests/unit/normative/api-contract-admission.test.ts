import { expect, it } from "vitest";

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
