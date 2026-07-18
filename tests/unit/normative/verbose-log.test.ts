import { afterEach, describe, expect, it, vi } from "vitest";

import { verboseLog } from "../../../src/diagnostics/verbose-log";
import {
  redactHeaderPreview,
  redactText
} from "../../../src/diagnostics/redaction";

const SECRET_HEX = Array.from({ length: 32 }, (_, index) =>
  index.toString(16).padStart(2, "0")
).join("");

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

  it("redacts diagnostic text and security-sensitive headers", () => {
    expect(redactText(`secret=${SECRET_HEX}`)).toBe("secret=[redacted]");
    expect(redactText(`secret=0x${SECRET_HEX}`)).toBe("secret=[redacted]");
    expect(redactText("signature sig-abc=:YWJjZGVm=:")).toBe(
      "signature [redacted]"
    );
    expect(redactHeaderPreview({
      Signature: "sig-abc=:abcdef:",
      "Signature-Input": `sig-abc=("@method");keyid="credential:test"`,
      Authorization: "Bearer secret",
      "X-Trace": `safe ${SECRET_HEX}`
    })).toEqual({
      Signature: "[redacted]",
      "Signature-Input": "[redacted]",
      Authorization: "[redacted]",
      "X-Trace": "safe [redacted]"
    });
  });

  it("redacts overlapping declared secrets independently of caller order", () => {
    expect(redactText("abcdef", ["abc", "abcdef"])).toBe("[redacted]");
    expect(redactText("abcdef", ["abcdef", "abc"])).toBe("[redacted]");
  });

  it("redacts a declared body before recognizable fragments can split it", () => {
    const body = `prefix-${SECRET_HEX}-suffix`;
    expect(redactText(`error echoed ${body}`, [body])).toBe(
      "error echoed [redacted]"
    );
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
