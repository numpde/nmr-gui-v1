import { expectTypeOf, it } from "vitest";
import type { DescriptionFieldProps } from "../../../src/ui/DescriptionField";

it("requires callers of the shared description field to supply its hint", () => {
  expectTypeOf<DescriptionFieldProps>().toMatchTypeOf<{ placeholder: string }>();
});
