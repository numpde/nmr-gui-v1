// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import { readRuntimeConfig } from "../../../src/config/runtime-config";

describe("runtime config", () => {
  afterEach(() => {
    delete window.__NMR_GUI_RUNTIME_CONFIG__;
  });

  it("normalizes a valid API origin", () => {
    window.__NMR_GUI_RUNTIME_CONFIG__ = {
      nmrApiOrigin: "https://api.example.test:8443"
    };

    expect(readRuntimeConfig()).toEqual({
      nmrApiOrigin: "https://api.example.test:8443"
    });
  });

  it("requires the runtime config global", () => {
    expect(() => readRuntimeConfig()).toThrow("Missing runtime config.");
  });

  it.each([
    ["ftp://api.example.test"],
    ["https://user:pass@api.example.test"],
    ["https://api.example.test/v1"],
    ["https://api.example.test?debug=1"],
    ["https://api.example.test#fragment"],
    ["not a url"],
    [42]
  ])("rejects invalid API origin %j", (nmrApiOrigin) => {
    window.__NMR_GUI_RUNTIME_CONFIG__ = { nmrApiOrigin };

    expect(() => readRuntimeConfig()).toThrow(
      "Runtime config nmrApiOrigin must be an HTTP(S) origin."
    );
  });
});
