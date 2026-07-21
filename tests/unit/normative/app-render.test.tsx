// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { App } from "../../../src/App";

describe("App skeleton", () => {
  it("renders the NMR workspace without API access", () => {
    render(<App runtimeConfig={{ nmrApiOrigin: "http://127.0.0.1:8000" }} />);

    expect(screen.getByRole("heading", { name: "NMR workspace" })).toBeTruthy();
    expect(screen.getByRole("form", { name: "Credential" })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Credential JSON" })).toBeTruthy();
  });
});
