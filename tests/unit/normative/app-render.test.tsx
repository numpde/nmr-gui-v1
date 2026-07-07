// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { App } from "../../../src/App";

describe("App skeleton", () => {
  it("renders the auth diagnostic shell without API access", () => {
    render(<App />);

    expect(screen.getByRole("heading", { name: "Auth diagnostic" })).toBeTruthy();
    expect(screen.getByText("Credential")).toBeTruthy();
    expect(screen.getByText("Signing preview")).toBeTruthy();
    expect(screen.getByText("API probe")).toBeTruthy();
  });
});
