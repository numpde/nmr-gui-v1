// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { principalRef } from "../helpers/public-api-refs";
import {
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
    const renderedKeys: number[] = [];
    const view = render(
      <PreferenceProbe scope={firstScope} renderedKeys={renderedKeys} />
    );

    expect(screen.getByRole("status").textContent).toBe("0");
    fireEvent.click(screen.getByRole("button", { name: "Advance key" }));
    const firstStorageKey = onlyStoredKey();

    renderedKeys.length = 0;
    view.rerender(
      <PreferenceProbe scope={secondScope} renderedKeys={renderedKeys} />
    );
    expect(screen.getByRole("status").textContent).toBe("0");
    expect(renderedKeys).not.toContain(1);
    fireEvent.click(screen.getByRole("button", { name: "Advance key" }));
    const secondStorageKey = storedKeys().find((key) => key !== firstStorageKey);
    if (secondStorageKey === undefined) {
      throw new Error("Missing second user's stored color key.");
    }
    view.rerender(
      <PreferenceProbe scope={firstScope} renderedKeys={renderedKeys} />
    );
    expect(screen.getByRole("status").textContent).toBe("1");
    localStorage.setItem(firstStorageKey, "72");
    fireEvent(window, new StorageEvent("storage", {
      key: firstStorageKey,
      newValue: "72",
      storageArea: localStorage
    }));
    expect(screen.getByRole("status").textContent).toBe("72");

    localStorage.setItem(secondStorageKey, "invalid");
    view.rerender(
      <PreferenceProbe scope={secondScope} renderedKeys={renderedKeys} />
    );
    expect(screen.getByRole("status").textContent).toBe("0");
  });
});

function onlyStoredKey(): string {
  const keys = storedKeys();
  if (keys.length !== 1) throw new Error("Expected one stored color key.");
  return keys[0]!;
}

function storedKeys(): string[] {
  return Array.from(
    { length: localStorage.length },
    (_, index) => localStorage.key(index)
  ).filter((key): key is string => key !== null);
}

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
