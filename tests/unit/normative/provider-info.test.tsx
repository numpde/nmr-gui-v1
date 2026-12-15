// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ProviderInfo } from "../../../src/features/workspace/ProviderInfo";

afterEach(cleanup);

describe("ProviderInfo", () => {
  it("links the info symbol to the first safe web URL", () => {
    const description =
      "Details at https://user:secret@example.test/private, then https://example.test/about).";
    render(<ProviderInfo
      description={description}
      label="Example provider"
      tooltipId="provider-about-example"
    />);

    const link = screen.getByRole("link", {
      name: "Open information about Example provider in a new tab"
    });
    const tooltip = screen.getByRole("tooltip", { hidden: true });
    expect(link.getAttribute("href")).toBe("https://example.test/about");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(link.getAttribute("aria-describedby")).toBe(tooltip.id);
    expect(tooltip.textContent).toBe(description);
  });

  it("offers a help button without a safe web URL", () => {
    render(<ProviderInfo
      description="Contact javascript:alert(1) or www.example.test."
      label="Example provider"
      tooltipId="provider-about-example"
    />);

    const info = screen.getByRole("button", { name: "About Example provider" });
    expect(info.getAttribute("type")).toBe("button");
    expect(info.getAttribute("aria-describedby"))
      .toBe(screen.getByRole("tooltip", { hidden: true }).id);
    expect(screen.queryByRole("link")).toBeNull();
  });
});
