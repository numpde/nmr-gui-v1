// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { WorkspaceColumnNavigationControl } from "../../../src/features/workspace/WorkspaceColumnNavigationControl";
import { principalRef } from "../helpers/public-api-refs";
import type { ScopedPreferenceScope } from "../../../src/ui/scoped-integer-preference";
import {
  useWorkspaceColumnNavigationPreference
} from "../../../src/ui/workspace-column-navigation-preference";

const firstUser = scope("first");
const secondUser = scope("second");

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("workspace column navigation preference", () => {
  it("restores one user's setting without changing another user's default", () => {
    const view = render(<PreferenceHarness scope={firstUser} />);
    let control = screen.getByRole("button", {
      name: "Automatically reveal relevant columns"
    });
    expect(control.getAttribute("aria-pressed")).toBe("true");
    expect(control.title).toBe("Automatic column reveal: on");

    fireEvent.click(control);
    expect(control.getAttribute("aria-pressed")).toBe("false");
    expect(control.title).toBe("Automatic column reveal: off");

    view.rerender(<PreferenceHarness scope={secondUser} />);
    expect(control.getAttribute("aria-pressed")).toBe("true");

    view.unmount();
    render(<PreferenceHarness scope={firstUser} />);
    control = screen.getByRole("button", {
      name: "Automatically reveal relevant columns"
    });
    expect(control.getAttribute("aria-pressed")).toBe("false");
  });
});

function PreferenceHarness({ scope }: Readonly<{ scope: ScopedPreferenceScope }>) {
  const [enabled, toggle] = useWorkspaceColumnNavigationPreference(scope);
  return <WorkspaceColumnNavigationControl
    enabled={enabled}
    onToggle={toggle}
  />;
}

function scope(user: string): ScopedPreferenceScope {
  return {
    apiOrigin: "https://api.example.test",
    principalRef: principalRef(`principal:user:${user}`)
  };
}
