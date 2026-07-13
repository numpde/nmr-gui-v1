import { describe, expect, it } from "vitest";

import { developerSnapshotUrl } from "../../../src/diagnostics/developer-snapshot-url";

describe("developer snapshot URL", () => {
  it("always redacts an opaque pagination cursor", () => {
    expect(
      developerSnapshotUrl(
        "https://api.example.test/v1/jobs?limit=100&cursor=opaque_page_two",
        []
      )
    ).toBe(
      "https://api.example.test/v1/jobs?limit=100&cursor=%5Bredacted%5D"
    );
  });

  it("redacts duplicate cursor values and additional scoped parameters", () => {
    const rendered = developerSnapshotUrl(
      "https://api.example.test/v1/jobs?project_ref=project%3Aalpha&cursor=first&cursor=second",
      [],
      ["project_ref"]
    );

    expect(rendered).toBe(
      "https://api.example.test/v1/jobs?project_ref=%5Bredacted%5D&cursor=%5Bredacted%5D"
    );
    expect(rendered).not.toContain("first");
    expect(rendered).not.toContain("second");
  });

  it("continues to redact secrets outside query parameters", () => {
    expect(
      developerSnapshotUrl(
        "https://api.example.test/v1/jobs/secret-job?limit=100",
        ["secret-job"]
      )
    ).toBe("https://api.example.test/v1/jobs/[redacted]?limit=100");
  });

  it("fails closed for malformed URLs", () => {
    expect(
      developerSnapshotUrl("not a URL?cursor=opaque_page_two", [])
    ).toBe("[invalid URL]");
  });
});
