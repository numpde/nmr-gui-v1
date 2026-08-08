import { describe, expect, it } from "vitest";

import type {
  ExecutionAttemptReadCoordinatorPorts
} from "../../../src/features/workspace/coordinators/execution-attempt-read-coordinator";

type ExecutionAttemptRun = ReturnType<
  ExecutionAttemptReadCoordinatorPorts["requests"]["begin"]
>;
type ExecutionAttemptReadOptions = Parameters<
  ExecutionAttemptReadCoordinatorPorts["requests"]["executeRead"]
>[0];
type ExecutionAttemptSignedRequest = Awaited<
  ReturnType<
    ExecutionAttemptReadCoordinatorPorts["signedRequestPreparer"]["sign"]
  >
>;

function checkSignedRequest(
  request: ExecutionAttemptSignedRequest
): void {
  const method: "GET" = request.method;
  const body: undefined = request.body;
  void method;
  void body;

  // @ts-expect-error ExecutionAttempt reads cannot produce PUT requests.
  const put: "PUT" = request.method;
  void put;
}

function checkReadOptions(options: ExecutionAttemptReadOptions): void {
  const owner: "execution-attempt-list" = options.request.owner;
  void owner;

  // @ts-expect-error executeRead is bound to execution-attempt-list.
  const otherOwner: "job-list" = options.request.owner;
  void otherOwner;
}

function checkPorts(ports: ExecutionAttemptReadCoordinatorPorts): void {
  const run: ExecutionAttemptRun = ports.requests.begin();
  const owner: "execution-attempt-list" = run.owner;
  void owner;
  void ports.requests.executeRead;
  void ports.controller.read;
  void ports.controller.beginRead;
  void ports.controller.ownsRead;
  void ports.controller.completeRead;
  void ports.signedRequestPreparer.sign;
  void ports.runJobExecutionAttemptList;
  void checkSignedRequest;
  void checkReadOptions;

  // @ts-expect-error Request ownership is already bound.
  ports.requests.begin("job-list");
  // @ts-expect-error Coordinator cannot cancel arbitrary request owners.
  void ports.requests.cancel;
  // @ts-expect-error Request release remains SignedRequestRuntime authority.
  void ports.requests.release;
  // @ts-expect-error Context reset remains transition-executor authority.
  void ports.controller.reset;
  // @ts-expect-error Subscription remains controller-hook authority.
  void ports.controller.subscribe;
  // @ts-expect-error AnalysisResult operations are not part of this controller.
  void ports.controller.beginResultReadRef;
  // @ts-expect-error Only bodyless GET signing is available.
  void ports.signedRequestPreparer.json;
  // @ts-expect-error Bodyless PUT signing is unavailable.
  void ports.signedRequestPreparer.put;
  // @ts-expect-error Ordinary reads do not arm tab-local mutation recovery.
  void ports.armTabLocalRecovery;
}

void checkPorts;

describe("ExecutionAttempt read coordinator Ports", () => {
  it("keeps the compile-time capability checks in the unit lane", () => {
    expect(true).toBe(true);
  });
});
