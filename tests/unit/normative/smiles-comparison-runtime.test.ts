import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  compareSmiles
} from "../../../src/features/workspace/result-presentation/smiles-comparison-runtime";

class FakeWorker {
  static latest: FakeWorker;

  onerror: ((event: ErrorEvent) => unknown) | null = null;
  onmessage: ((event: MessageEvent<unknown>) => unknown) | null = null;
  onmessageerror: ((event: MessageEvent<unknown>) => unknown) | null = null;
  readonly postMessage = vi.fn();
  readonly terminate = vi.fn();

  constructor() {
    FakeWorker.latest = this;
  }

  respond(data: unknown): void {
    this.onmessage?.({ data } as MessageEvent<unknown>);
  }
}

beforeEach(() => {
  vi.stubGlobal("Worker", FakeWorker);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("SMILES comparison Worker lifecycle", () => {
  it("returns validated identities and terminates the Worker", async () => {
    const result = compareSmiles(["CCO"], new AbortController().signal);
    FakeWorker.latest.respond({
      identities: [{ withStereo: "stereo", withoutStereo: "plain" }]
    });

    await expect(result).resolves.toEqual([
      { withStereo: "stereo", withoutStereo: "plain" }
    ]);
    expect(FakeWorker.latest.postMessage).toHaveBeenCalledWith({
      candidates: ["CCO"]
    });
    expect(FakeWorker.latest.terminate).toHaveBeenCalledOnce();
  });

  it("terminates and rejects comparison when its caller cancels", async () => {
    const controller = new AbortController();
    const result = compareSmiles(["CCO"], controller.signal);

    controller.abort();

    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    expect(FakeWorker.latest.terminate).toHaveBeenCalledOnce();
  });

  it("rejects an empty identity without leaving the Worker running", async () => {
    const result = compareSmiles(["CCO"], new AbortController().signal);
    FakeWorker.latest.respond({
      identities: [{ withStereo: "", withoutStereo: "plain" }]
    });

    await expect(result).rejects.toThrow("returned invalid data");
    expect(FakeWorker.latest.terminate).toHaveBeenCalledOnce();
  });

  it("terminates comparison at its finite deadline", async () => {
    vi.useFakeTimers();
    const result = compareSmiles(["CCO"], new AbortController().signal);
    const rejection = expect(result).rejects.toThrow("browser time limit");

    await vi.advanceTimersByTimeAsync(5_000);

    await rejection;
    expect(FakeWorker.latest.terminate).toHaveBeenCalledOnce();
  });
});
