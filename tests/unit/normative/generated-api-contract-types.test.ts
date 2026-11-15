import { expectTypeOf, it } from "vitest";

import type { components } from "../../../src/generated/nmr-api/public-api";

it("retains ref sibling fields in generated component types", () => {
  expectTypeOf<components["schemas"]["UploadMetadataResponseV1"]>()
    .toMatchTypeOf<{
      schema_id: "nmr.upload.metadata.response.v1";
      upload_ref: string;
      byte_length: number;
    }>();
});
