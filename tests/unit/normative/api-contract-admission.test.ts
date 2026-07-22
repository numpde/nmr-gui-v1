import { expect, it } from "vitest";

it(
  "admits the mounted contracts across the static application graph",
  async () => {
    const application = await import("../../../src/bootstrap");

    expect(application.mountApplication).toBeTypeOf("function");
  },
  30_000,
);
