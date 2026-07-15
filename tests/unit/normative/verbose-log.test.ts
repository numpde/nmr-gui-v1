import { afterEach, describe, expect, it, vi } from "vitest";

import { verboseLog } from "../../../src/diagnostics/verbose-log";

describe("verbose logging", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("does not call console.log when verbose mode is off", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});

    verboseLog({
      enabled: false,
      label: "probe",
      headers: {
        Signature: "sig-abc=:secret:",
        "Signature-Input": "sig-abc=(...)"
      }
    });

    expect(log).not.toHaveBeenCalled();
  });

  it("redacts signed headers when verbose mode is on", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});

    verboseLog({
      enabled: true,
      label: "probe",
      status: 401,
      headers: {
        Signature: "sig-abc=:secret:",
        "Signature-Input": "sig-abc=(...)",
        Accept: "application/json"
      }
    });

    expect(log).toHaveBeenCalledWith("[nmr-gui] probe", {
      headers: {
        Signature: "[redacted]",
        "Signature-Input": "[redacted]",
        Accept: "application/json"
      },
      status: 401
    });
  });

  it("does not let a failing console sink escape into workflow code", () => {
    vi.spyOn(console, "log").mockImplementation(() => {
      throw new Error("console unavailable");
    });

    expect(() => verboseLog({ enabled: true, label: "probe" })).not.toThrow();
  });
});
