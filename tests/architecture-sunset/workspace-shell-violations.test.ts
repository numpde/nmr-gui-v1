import * as ts from "typescript";
import { describe, expect, it } from "vitest";

import {
  workspaceShellViolations,
  workspaceShellViolationsFromSource,
  type WorkspaceShellRule
} from "./workspace-shell-violations";

function inspect(
  text: string,
  options: Readonly<{
    resolvedCoordinatorFactories?: readonly string[];
    runnerNames?: readonly string[];
  }> = {}
) {
  const source = ts.createSourceFile(
    "fixture.tsx",
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  return workspaceShellViolationsFromSource(source, options);
}

function rules(text: string): WorkspaceShellRule[] {
  return inspect(text).map((violation) => violation.rule);
}

describe("workspace shell violation policy", () => {
  it("permits ordinary reads from any resolved semantic controller", () => {
    expect(rules(`
      import { useNewController as useRenamed } from "./use-new-controller";
      const binding = useRenamed();
      const { controller } = binding;
      const { read: inspectCurrent } = controller;
      function projection() {
        binding.controller.read();
        controller.read();
        inspectCurrent();
      }
    `)).toEqual([]);
  });

  it("permits semantic-controller reads through namespace imports", () => {
    expect(rules(`
      import * as feature from "./use-new-controller";
      const { controller } = feature.useNewController();
      function projection() { controller.read(); }
    `)).toEqual([]);
  });

  it("does not grant controller authority to lookalikes or shadows", () => {
    expect(rules(`
      import { useNewController } from "./lookalike";
      const { controller } = useNewController();
      controller.read();
      controller.reset();
      import { useJobCancellationController } from "./use-job-cancellation-controller";
      const { controller: semanticController } = useJobCancellationController();
      function callback(semanticController: { read(): void; reset(): void }) {
        semanticController.read();
        semanticController.reset();
      }
      function shadowedHook(
        useJobCancellationController: () => {
          controller: { read(): void; reset(): void }
        }
      ) {
        const { controller } = useJobCancellationController();
        controller.read();
        controller.reset();
      }
    `)).toEqual([]);
  });

  it("fails unknown and aliased controller operations closed as mutations", () => {
    const violations = inspect(`
      import { useNewController } from "./use-new-controller";
      const { controller } = useNewController();
      const { reset: resetExact } = controller;
      function directCommand() { controller.observe(); }
      function resetCommand() { resetExact(); }
      function reconcileCommand() { controller.reconcile(candidate); }
      function subscribeCommand() { controller.subscribe(listener); }
      function nestedCommand() { controller.child.read(); }
    `);
    expect(violations.map(({ entryPoint, rule }) => [entryPoint, rule])).toEqual([
      ["directCommand", "shell-controller-mutation"],
      ["resetCommand", "shell-controller-mutation"],
      ["reconcileCommand", "shell-controller-mutation"],
      ["subscribeCommand", "shell-controller-mutation"],
      ["nestedCommand", "shell-controller-mutation"]
    ]);
  });

  it("reports async and effect ownership independently of an admitted read", () => {
    const violations = inspect(`
      import { useEffect } from "react";
      import { useNewController } from "./use-new-controller";
      const { controller } = useNewController();
      async function projection() { controller.read(); }
      useEffect(() => {
        controller.read();
        controller.reset();
      }, []);
    `);
    expect(violations.map(({ entryPoint, rule }) => [entryPoint, rule])).toEqual([
      ["projection", "async-function"],
      ["useEffect@6", "effect-controller-mutation"]
    ]);
  });

  it("permits only direct capabilities granted to resolved effect owners", () => {
    const module = "./coordinators/exact-coordinator";
    expect(inspect(`
      import { createExactCoordinator as makeExact, type ExactCoordinatorPorts as ExactPorts } from "${module}";
      import { useSignedRequestRuntime } from "./use-signed-request-runtime";
      import { useJobCancellationController } from "./use-job-cancellation-controller";
      import { createSignedRequestPreparer } from "./signed-request-preparer";
      const { runtime: signedRequests } = useSignedRequestRuntime();
      const { controller } = useJobCancellationController();
      const preparer = createSignedRequestPreparer(options);
      const coordinator = makeExact({
        controller: {
          stop: () => controller.stopTracking(candidate)
        },
        requests: {
          begin: () => signedRequests.begin("exact")
        },
        signedRequestPreparer: {
          sign: (input) => preparer.get(input)
        }
      } satisfies ExactPorts);
      const executor = makeConsequenceExecutor({
        cancelCurrent: () => signedRequests.cancel("exact")
      } satisfies ConsequencePorts);
    `, {
      resolvedCoordinatorFactories: ["makeExact", "makeConsequenceExecutor"]
    })).toEqual([]);

    const lookalike = inspect(`
      import { createExactCoordinator as makeExact, type ExactCoordinatorPorts as ExactPorts } from "./lookalike";
      import { useSignedRequestRuntime } from "./use-signed-request-runtime";
      const { runtime: signedRequests } = useSignedRequestRuntime();
      makeExact({ requests: { begin: () => signedRequests.begin("exact") } } satisfies ExactPorts);
    `);
    expect(lookalike.map((violation) => violation.rule)).toEqual([
      "command-transport"
    ]);
  });

  it("rejects extracted and multi-call adapter lookalikes", () => {
    const module = "./coordinators/exact-coordinator";
    const violations = inspect(`
      import { createExactCoordinator, type ExactCoordinatorPorts as ExactPorts } from "${module}";
      import { useSignedRequestRuntime } from "./use-signed-request-runtime";
      import { useJobCancellationController } from "./use-job-cancellation-controller";
      const { runtime: signedRequests } = useSignedRequestRuntime();
      const { controller } = useJobCancellationController();
      const extracted = () => signedRequests.begin("exact");
      createExactCoordinator({
        requests: {
          extracted,
          disguised: () => {
            harmlessLookingWork();
            signedRequests.begin("exact");
          },
          mixed: () => {
            signedRequests.begin("exact");
            controller.stopTracking(candidate);
          }
        }
      } satisfies ExactPorts);
    `, { resolvedCoordinatorFactories: ["createExactCoordinator"] });
    expect(violations[0]).toMatchObject({
      entryPoint: "extracted",
      rule: "command-transport"
    });
    expect(violations[1]).toMatchObject({
      rule: "command-transport"
    });
    const mixed = violations.slice(2);
    expect(mixed.map((violation) => violation.rule)).toEqual([
      "command-transport",
      "shell-controller-mutation"
    ]);
    expect(new Set(mixed.map((violation) => violation.entryPoint)).size).toBe(1);
    expect(mixed[0]?.entryPoint).toMatch(/^callback@/);
  });

  it("permits cleanup-only cancellation and rejects effect-owned effects", () => {
    const violations = inspect(`
      import { useEffect } from "react";
      import { useSignedRequestRuntime } from "./use-signed-request-runtime";
      import { useJobCancellationController } from "./use-job-cancellation-controller";
      const { runtime: signedRequests } = useSignedRequestRuntime();
      const { controller } = useJobCancellationController();
      useEffect(() => () => signedRequests.cancelAll(), []);
      useEffect(() => () => signedRequests.cancelAll(), [scope]);
      useEffect(() => { signedRequests.cancelAll(); }, []);
      useEffect(() => { controller.reconcileStopped(context, jobs); }, []);
    `);
    expect(violations.map(({ entryPoint, rule }) => [entryPoint, rule])).toEqual([
      ["useEffect@8", "command-transport"],
      ["useEffect@9", "command-transport"],
      ["useEffect@10", "effect-controller-mutation"]
    ]);
  });

  it("resolves controller hooks called through namespace imports", () => {
    expect(rules(`
      import * as cancellation from "./use-job-cancellation-controller";
      const { controller } = cancellation.useJobCancellationController();
      function command() { controller.stopTracking(candidate); }
    `)).toEqual(["shell-controller-mutation"]);
  });

  it("permits only the two audited manual controller commands", () => {
    const violations = inspect(`
      import { useProjectDirectoryController } from "./use-project-directory-controller";
      import { useJobDirectoryController } from "./use-job-directory-controller";
      const { controller: projectDirectoryController } = useProjectDirectoryController();
      const { controller: jobDirectoryController } = useJobDirectoryController();
      function selectDiscoveredProjectRef() { projectDirectoryController.selectRef(scope, projectRef); }
      function selectRetainedJobRef() { jobDirectoryController.selectFromListRef(scope, jobRef); }
      function applyJobDirectorySelection() { jobDirectoryController.selectFromListRef(scope, jobRef); }
    `);
    expect(violations.map(({ entryPoint, rule }) => [entryPoint, rule])).toEqual([
      ["applyJobDirectorySelection", "shell-controller-mutation"]
    ]);
  });

  it("rejects command-time request, signing, and credential persistence authority", () => {
    const violations = inspect(`
      import { useSignedRequestRuntime } from "./use-signed-request-runtime";
      import { createSignedRequestPreparer } from "./signed-request-preparer";
      import { useCredentialPersistence } from "./use-credential-persistence";
      const { runtime: signedRequests } = useSignedRequestRuntime();
      const preparer = createSignedRequestPreparer(options);
      const persistence = useCredentialPersistence(options);
      const { forget: erase } = persistence;
      function transportCommand() { signedRequests.cancel("job"); }
      function signingCommand() { preparer.put(input); }
      function rememberCommand() { persistence.remember(credential); }
      function forgetCommand() { erase(); }
    `);
    expect(violations.map(({ entryPoint, rule }) => [entryPoint, rule])).toEqual([
      ["transportCommand", "command-transport"],
      ["signingCommand", "command-signing"],
      ["rememberCommand", "credential-persistence"],
      ["forgetCommand", "credential-persistence"]
    ]);
  });

  it("resolves aliased API authorities and selected-Job consequence planning", () => {
    const violations = inspect(`
      import { runJobList as run } from "./workspace-ports";
      import { buildJobListUrl as build } from "./job-list-api";
      import { developerSnapshotFromReadUpdate as snapshot } from "./developer-request-snapshot";
      import { planSelectedJobChange as planSelection } from "./workspace-context-transition";
      function runnerCommand() { run(request); }
      function builderCommand() { build(scope); }
      function evidenceCommand() { snapshot(result); }
      function consequenceCommand() { planSelection(change); }
    `, { runnerNames: ["runJobList"] });
    expect(violations.map(({ entryPoint, rule }) => [entryPoint, rule])).toEqual([
      ["runnerCommand", "api-runner"],
      ["builderCommand", "api-request-builder"],
      ["evidenceCommand", "developer-evidence"],
      ["consequenceCommand", "selected-job-consequence"]
    ]);
  });

  it("rejects async, await, try, and browser lifecycle ownership", () => {
    const violations = inspect(`
      const display = { window: "wide" };
      const { window: displayWidth } = display;
      async function passiveWrapper() { return value; }
      async function awaitedWorkflow() { await work(); }
      function caughtWorkflow() { try { work(); } catch (error) { fail(error); } }
      function fileWorkflow() { return new FileReader(); }
      function unloadWorkflow() { window.addEventListener("beforeunload", listener); }
      function documentWorkflow() { document.querySelector("main"); }
      function storageWorkflow() { localStorage.removeItem("credential"); }
      function locationProjection() { return window.location; }
      function userAgentProjection() { return navigator.userAgent; }
    `);
    expect(violations.map(({ entryPoint, rule }) => [entryPoint, rule])).toEqual([
      ["passiveWrapper", "async-function"],
      ["awaitedWorkflow", "async-function"],
      ["awaitedWorkflow", "await-expression"],
      ["caughtWorkflow", "try-lifecycle"],
      ["fileWorkflow", "browser-capability"],
      ["unloadWorkflow", "browser-capability"],
      ["documentWorkflow", "browser-capability"],
      ["storageWorkflow", "browser-capability"],
      ["locationProjection", "browser-capability"],
      ["userAgentProjection", "browser-capability"]
    ]);
  });

  it("keeps live coordinator capabilities and unmount cleanup out of the residual inventory", () => {
    const violations = workspaceShellViolations();
    expect(
      violations.filter((violation) => /[Cc]oordinator\./.test(violation.entryPoint))
    ).toEqual([]);
    expect(
      violations.filter(
        (violation) =>
          violation.rule === "command-transport" &&
          violation.entryPoint.startsWith("useEffect@")
      )
    ).toEqual([]);
  });

  it("does not inherit authority through a shadowing parameter", () => {
    expect(rules(`
      import { useSignedRequestRuntime } from "./use-signed-request-runtime";
      const { runtime: signedRequests } = useSignedRequestRuntime();
      function localCallback(signedRequests: { cancel(): void }) {
        signedRequests.cancel();
      }
    `)).toEqual([]);
  });
});
