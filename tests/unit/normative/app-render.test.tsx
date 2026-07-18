// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { App } from "../../../src/App";

describe("App skeleton", () => {
  it("renders the NMR workspace without API access", () => {
    render(<App runtimeConfig={{ nmrApiOrigin: "http://127.0.0.1:8000" }} />);

    expect(screen.getByRole("heading", { name: "NMR workspace" })).toBeTruthy();
    expect(screen.getByText("Credential")).toBeTruthy();
    expect(screen.getByText("Request signing")).toBeTruthy();
    expect(screen.getByText("http://127.0.0.1:8000")).toBeTruthy();
  });
});
