// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import { readRuntimeConfig } from "../../../src/config/runtime-config";

describe("runtime config", () => {
  afterEach(() => {
    delete window.__NMR_GUI_RUNTIME_CONFIG__;
  });

  it.each([
    "https://api.example.test",
    "https://api.example.test:8443",
    "http://127.0.0.1:8000",
    "https://[::1]",
    "https://[::1]:8443"
  ])("accepts canonical API origin %s without normalization", (nmrApiOrigin) => {
    window.__NMR_GUI_RUNTIME_CONFIG__ = { nmrApiOrigin, sourceCommit: null };

    const config = readRuntimeConfig();
    expect(config).toEqual({
      nmrApiOrigin,
      sourceCommit: null
    });
    expect(Object.isFrozen(config)).toBe(true);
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
    ["HTTPS://api.example.test"],
    ["https://API.example.test"],
    ["https://api.example.test/"],
    ["https://api.example.test:443"],
    ["http://api.example.test:80"],
    ["https://api.example.test:08443"],
    ["http://127.1:8000"],
    ["http://127.00.0.1:8000"],
    ["http://256.0.0.1:8000"],
    ["https://api.0x7f"],
    ["https://[2001:db8::1]:8443"],
    ["not a url"],
    [42]
  ])("rejects invalid API origin %j", (nmrApiOrigin) => {
    window.__NMR_GUI_RUNTIME_CONFIG__ = { nmrApiOrigin, sourceCommit: null };

    expect(() => readRuntimeConfig()).toThrow(
      "Runtime config nmrApiOrigin must use a canonical HTTP(S) origin with lowercase DNS, IPv4, or [::1]."
    );
  });

  it("accepts an exact lowercase Git commit", () => {
    const sourceCommit = "0123456789abcdef0123456789abcdef01234567";
    window.__NMR_GUI_RUNTIME_CONFIG__ = {
      nmrApiOrigin: "https://api.example.test",
      sourceCommit
    };

    expect(readRuntimeConfig().sourceCommit).toBe(sourceCommit);
  });

  it("accepts a full SHA-256 Git commit", () => {
    const sourceCommit = "0123456789abcdef".repeat(4);
    window.__NMR_GUI_RUNTIME_CONFIG__ = {
      nmrApiOrigin: "https://api.example.test",
      sourceCommit
    };

    expect(readRuntimeConfig().sourceCommit).toBe(sourceCommit);
  });

  it.each([
    undefined,
    "",
    "0123456",
    "0123456789ABCDEF0123456789ABCDEF01234567",
    "g123456789abcdef0123456789abcdef01234567"
  ])("rejects invalid source commit %j", (sourceCommit) => {
    window.__NMR_GUI_RUNTIME_CONFIG__ = {
      nmrApiOrigin: "https://api.example.test",
      sourceCommit
    };

    expect(() => readRuntimeConfig()).toThrow(
      "Runtime config sourceCommit must be null or a full lowercase hexadecimal Git object ID."
    );
  });
});
