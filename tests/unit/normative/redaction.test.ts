import { describe, expect, it } from "vitest";

import {
  redactHeaderPreview,
  redactText
} from "../../../src/diagnostics/redaction";

const SECRET_HEX = Array.from({ length: 32 }, (_, index) =>
  index.toString(16).padStart(2, "0")
).join("");

describe("diagnostic redaction", () => {
  it("redacts recognizable secrets and security-sensitive headers", () => {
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
});
