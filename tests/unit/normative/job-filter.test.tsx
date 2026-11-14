// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { JobFilter, jobMatchesFilter, type JobFilterValue } from "../../../src/features/workspace/JobFilter";
import { jobSnapshot } from "../helpers/job-snapshot";

afterEach(cleanup);

describe("Jobs filter", () => {
  it("matches displayed job content without case sensitivity", () => {
    const job = jobSnapshot();
    const text = (query: string) => jobMatchesFilter(job, { kind: "text", text: query });
    expect(text("  TEST  ")).toBe(true);
    expect(text("NMR")).toBe(true);
    expect(text("JOB:ONE")).toBe(true);
    expect(text("open")).toBe(true);
    expect(text("missing")).toBe(false);
    expect(text("  ")).toBe(true);
    expect(jobMatchesFilter(job, { kind: "analysis", text: "nmr" })).toBe(true);
    expect(jobMatchesFilter(job, { kind: "analysis", text: "nm" })).toBe(false);
  });

  it("accepts free text and selecting a kind switches to exact matching", async () => {
    function Example() {
      const [value, setValue] = useState<JobFilterValue>({ kind: "text", text: "" });
      return <JobFilter value={value} onChange={setValue} kinds={["nmr", "other"]} />;
    }
    render(<Example />);
    const input = screen.getByRole<HTMLInputElement>("combobox", { name: "Filter loaded jobs" });
    fireEvent.change(input, { target: { value: "a job description" } });
    expect(input.value).toBe("a job description");
    fireEvent.click(screen.getByRole("button", { name: "Choose an analysis kind" }));
    const option = await screen.findByRole("option", { name: "nmr" });
    fireEvent.click(option);
    await waitFor(() => expect(input.value).toBe("nmr"));
    expect(screen.getByText("Exact analysis kind")).toBeDefined();
    fireEvent.change(input, { target: { value: "nm" } });
    expect(screen.queryByText("Exact analysis kind")).toBeNull();
    fireEvent.change(input, { target: { value: "nmr" } });
    fireEvent.click(screen.getByRole("button", { name: "Choose an analysis kind" }));
    fireEvent.click(await screen.findByRole("option", { name: "nmr" }));
    expect(screen.getByText("Exact analysis kind")).toBeDefined();
  });
});
