// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { schema as conditionSchema } from "../../../src/generated/nmr-api/schema-ExecutionAttemptConditionCode";
import { ColumnExecutionAttempt } from "../../../src/features/workspace/ColumnExecutionAttempt";
import { executionAttemptRef, providerRef } from "../helpers/public-api-refs";

describe("Attempt condition captions", () => {
  afterEach(cleanup);

  it("keeps the failure explanation visible and treats provider details as literal text", () => {
    const details = "<img src=x> [link](https://example.test)";
    const { container } = render(<ColumnExecutionAttempt identityColorKey={0} attempt={{
      executionAttemptRef: executionAttemptRef(`execution_attempt:sha256:${"a".repeat(64)}`),
      providerRef: providerRef("provider:example"),
      state: "failed", providerCondition: null,
      providerFailure: { code: "invalid_input", message: "Check the spectrum.", details },
      startedAt: "2026-09-28T09:00:00Z", updatedAt: "2026-09-28T10:00:00Z"
    }} />);
    const explanation = screen.getByText("Check the spectrum.");
    expect(explanation.closest("details")).toBeNull();
    expect(explanation.style.webkitLineClamp).toBe("10");
    const report = screen.getByText(details).closest("details");
    expect(report?.open).toBe(false);
    screen.getByText("Provider details").click();
    expect(report?.open).toBe(true);
    expect(container.querySelector("details img, details a")).toBeNull();
  });

  it("offers help for a failed calculation without advising a repeat", () => {
    render(<ColumnExecutionAttempt identityColorKey={0} attempt={{
      executionAttemptRef: executionAttemptRef(`execution_attempt:sha256:${"a".repeat(64)}`),
      providerRef: providerRef("provider:example"),
      state: "failed", providerCondition: null,
      providerFailure: {
        code: "scientific_failed",
        message: "The model calculation failed. No candidate result is available."
      },
      startedAt: "2026-09-28T09:00:00Z", updatedAt: "2026-09-28T10:00:00Z"
    }} />);
    expect(screen.getByText(/contact the provider with the execution attempt reference/).closest("details")).toBeNull();
    expect(screen.getByRole("button", { name: "Show Execution attempt reference" })).toBeDefined();
    expect(screen.queryByText(/try again|resubmit/i)).toBeNull();
  });

  it("shows an unknown reported code without inventing an explanation", () => {
    render(<ColumnExecutionAttempt identityColorKey={0} attempt={{
      executionAttemptRef: executionAttemptRef(`execution_attempt:sha256:${"a".repeat(64)}`),
      providerRef: providerRef("provider:example"),
      state: "in_progress", providerCondition: {
        code: "unrecognized_condition", observedAt: "2026-09-28T10:00:00Z"
      },
      startedAt: "2026-09-28T09:00:00Z", updatedAt: "2026-09-28T10:00:00Z"
    }} />);
    expect(screen.getByText("unrecognized_condition")).toBeTruthy();
    expect(screen.queryByText("Condition", { selector: "dt" })).toBeNull();
    expect(screen.queryByText("Accepted", { selector: "dt" })).toBeNull();
    expect(screen.getByText("Progress updated", { selector: "dt" })
      .nextElementSibling?.querySelector("time")?.getAttribute("datetime"))
      .toBe("2026-09-28T10:00:00Z");
  });

  it.each([null, {
    code: conditionSchema.providerConditions.conditions.held.code,
    observedAt: "2026-09-28T10:00:00Z"
  }])("keeps the condition caption contextual without dropping its evidence: %j", condition => {
    render(<ColumnExecutionAttempt identityColorKey={0} attempt={{
      executionAttemptRef: executionAttemptRef(`execution_attempt:sha256:${"a".repeat(64)}`),
      providerRef: providerRef("provider:example"),
      state: "in_progress", providerCondition: condition,
      startedAt: "2026-09-28T09:00:00Z", updatedAt: "2026-09-28T10:00:00Z"
    }} />);
    const caption = screen.getAllByRole("term").find(term => term.textContent === "Condition");
    expect(caption?.nextElementSibling?.textContent).toBe(condition === null
      ? "We can’t confirm whether this run is still progressing. If it stays unchanged longer than expected, contact the provider operator and include this Attempt reference."
      : conditionSchema.providerConditions.conditions.held.message);
    if (condition !== null) {
      const accepted = screen.getAllByRole("term").find(term => term.textContent === "Accepted");
      expect(accepted?.nextElementSibling?.querySelector("time")?.getAttribute("datetime"))
        .toBe(condition.observedAt);
    }
  });
});
