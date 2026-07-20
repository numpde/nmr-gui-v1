import { expect, it } from "vitest";

it(
  "admits the checked-in contracts across the static application graph",
  async () => {
    const application = await import("../../../src/bootstrap");

    expect(application.mountApplication).toBeTypeOf("function");
  },
  30_000,
);
