import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  prepareSmiles,
  prepareSmilesFilter
} from "../../../src/features/workspace/result-presentation/smiles-preparation-runtime";

class FakeWorker {
  static latest: FakeWorker;
  static postMessageError: unknown;

  onerror: ((event: ErrorEvent) => unknown) | null = null;
  onmessage: ((event: MessageEvent<unknown>) => unknown) | null = null;
  onmessageerror: ((event: MessageEvent<unknown>) => unknown) | null = null;
  readonly postMessage = vi.fn(() => {
    if (FakeWorker.postMessageError !== undefined) {
      throw FakeWorker.postMessageError;
    }
  });
  readonly terminate = vi.fn();

  constructor() {
    FakeWorker.latest = this;
  }

  respond(data: unknown): void {
    this.onmessage?.({ data } as MessageEvent<unknown>);
  }
}

beforeEach(() => {
  FakeWorker.postMessageError = undefined;
  vi.stubGlobal("Worker", FakeWorker);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("SMILES preparation Worker lifecycle", () => {
  it("reports a valid but unadmitted filter without starting a Worker", async () => {
    const existingWorker = FakeWorker.latest;

    await expect(prepareSmilesFilter(
      "C".repeat(257),
      new AbortController().signal
    )).resolves.toEqual({ kind: "not-admitted" });
    expect(FakeWorker.latest).toBe(existingWorker);
  });

  it("returns validated canonical structures and terminates the Worker", async () => {
    const result = prepareSmiles(["CCO"], new AbortController().signal);
    FakeWorker.latest.respond({
      canonicalized: [{
        smiles: "CCO",
        formula: "C2H6O",
        withStereo: "stereo",
        withoutStereo: "plain"
      }]
    });

    await expect(result).resolves.toEqual([
      {
        smiles: "CCO",
        formula: "C2H6O",
        withStereo: "stereo",
        withoutStereo: "plain"
      }
    ]);
    expect(FakeWorker.latest.postMessage).toHaveBeenCalledWith({
      candidates: ["CCO"]
    });
    expect(FakeWorker.latest.terminate).toHaveBeenCalledOnce();
  });

  it("terminates and rejects preparation when its caller cancels", async () => {
    const controller = new AbortController();
    const result = prepareSmiles(["CCO"], controller.signal);

    controller.abort();

    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    expect(FakeWorker.latest.terminate).toHaveBeenCalledOnce();
  });

  it("rejects an empty canonical value without leaving the Worker running", async () => {
    const result = prepareSmiles(["CCO"], new AbortController().signal);
    FakeWorker.latest.respond({
      canonicalized: [{
        smiles: "",
        formula: "C2H6O",
        withStereo: "stereo",
        withoutStereo: "plain"
      }]
    });

    await expect(result).rejects.toThrow("returned invalid data");
    expect(FakeWorker.latest.terminate).toHaveBeenCalledOnce();
  });

  it("rejects a response that loses candidate positions", async () => {
    const result = prepareSmiles(
      ["CCO", "CCN"],
      new AbortController().signal
    );
    FakeWorker.latest.respond({
      canonicalized: [{
        smiles: "CCO",
        formula: "C2H6O",
        withStereo: "ethanol",
        withoutStereo: "ethanol"
      }]
    });

    await expect(result).rejects.toThrow("returned invalid data");
  });

  it("terminates preparation at its finite deadline", async () => {
    vi.useFakeTimers();
    const result = prepareSmiles(["CCO"], new AbortController().signal);
    const rejection = expect(result).rejects.toThrow("browser time limit");

    await vi.advanceTimersByTimeAsync(5_000);

    await rejection;
    expect(FakeWorker.latest.terminate).toHaveBeenCalledOnce();
  });

  it("cleans up immediately when the Worker rejects its input", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const removeAbortListener = vi.spyOn(controller.signal, "removeEventListener");
    FakeWorker.postMessageError = new DOMException(
      "The message could not be cloned.",
      "DataCloneError"
    );

    const result = prepareSmiles(["CCO"], controller.signal);

    await expect(result).rejects.toMatchObject({ name: "DataCloneError" });
    expect(FakeWorker.latest.terminate).toHaveBeenCalledOnce();
    expect(removeAbortListener).toHaveBeenCalledWith(
      "abort",
      expect.any(Function)
    );
    expect(vi.getTimerCount()).toBe(0);
  });
});
