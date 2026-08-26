// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { principalRef } from "../helpers/public-api-refs";
import {
  identityColorKeyStorageKey,
  type IdentityColorPreferenceScope,
  useIdentityColorKey
} from "../../../src/ui/identity-color-preference";

const firstScope: IdentityColorPreferenceScope = {
  apiOrigin: "https://api.example.test",
  principalRef: principalRef("principal:user:first")
};
const secondScope: IdentityColorPreferenceScope = {
  apiOrigin: "https://api.example.test",
  principalRef: principalRef("principal:user:second")
};

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("identity color preference", () => {
  it("retains and synchronizes each user's key", () => {
    localStorage.setItem(identityColorKeyStorageKey(firstScope), "48");
    localStorage.setItem(identityColorKeyStorageKey(secondScope), "invalid");
    const renderedKeys: number[] = [];
    const view = render(
      <PreferenceProbe scope={firstScope} renderedKeys={renderedKeys} />
    );

    expect(screen.getByRole("status").textContent).toBe("48");
    fireEvent.click(screen.getByRole("button", { name: "Advance key" }));
    expect(localStorage.getItem(identityColorKeyStorageKey(firstScope)))
      .toBe("49");

    renderedKeys.length = 0;
    view.rerender(
      <PreferenceProbe scope={secondScope} renderedKeys={renderedKeys} />
    );
    expect(screen.getByRole("status").textContent).toBe("0");
    expect(renderedKeys).not.toContain(49);
    view.rerender(
      <PreferenceProbe scope={firstScope} renderedKeys={renderedKeys} />
    );
    expect(screen.getByRole("status").textContent).toBe("49");
    fireEvent(window, new StorageEvent("storage", {
      key: identityColorKeyStorageKey(firstScope),
      newValue: "72",
      storageArea: localStorage
    }));
    expect(screen.getByRole("status").textContent).toBe("72");
  });
});

function PreferenceProbe({
  scope,
  renderedKeys
}: Readonly<{
  scope: IdentityColorPreferenceScope;
  renderedKeys: number[];
}>) {
  const [key, setKey] = useIdentityColorKey(scope);
  renderedKeys.push(key);
  return <>
    <output role="status">{key}</output>
    <button type="button" onClick={() => setKey(key + 1)}>Advance key</button>
  </>;
}
