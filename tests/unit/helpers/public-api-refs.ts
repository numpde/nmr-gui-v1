import {
  isAnalysisKindRef,
  type AnalysisKindRef
} from "../../../src/api/analysis-kind-ref";
import {
  isAnalysisResultRef,
  type AnalysisResultRef
} from "../../../src/api/analysis-result-ref";
import {
  isExecutionAttemptRef,
  type ExecutionAttemptRef
} from "../../../src/api/execution-attempt-ref";
import {
  isJobCancellationOperationRef,
  type JobCancellationOperationRef
} from "../../../src/api/job-cancellation-operation-ref";
import {
  isPrincipalRef,
  type PrincipalRef
} from "../../../src/api/principal-ref";
import { isProjectRef, type ProjectRef } from "../../../src/api/project-ref";
import { isProviderRef, type ProviderRef } from "../../../src/api/provider-ref";

export function analysisKindRef(value: unknown): AnalysisKindRef {
  if (!isAnalysisKindRef(value)) {
    throw new Error("Invalid test AnalysisKindRef fixture.");
  }
  return value;
}

export function analysisResultRef(value: unknown): AnalysisResultRef {
  if (!isAnalysisResultRef(value)) {
    throw new Error("Invalid test AnalysisResultRef fixture.");
  }
  return value;
}

export function executionAttemptRef(value: unknown): ExecutionAttemptRef {
  if (!isExecutionAttemptRef(value)) {
    throw new Error("Invalid test ExecutionAttemptRef fixture.");
  }
  return value;
}

export function jobCancellationOperationRef(
  value: unknown
): JobCancellationOperationRef {
  if (!isJobCancellationOperationRef(value)) {
    throw new Error("Invalid test JobCancellationOperationRef fixture.");
  }
  return value;
}

export function principalRef(value: unknown): PrincipalRef {
  if (!isPrincipalRef(value)) {
    throw new Error("Invalid test PrincipalRef fixture.");
  }
  return value;
}

export function projectRef(value: unknown): ProjectRef {
  if (!isProjectRef(value)) {
    throw new Error("Invalid test ProjectRef fixture.");
  }
  return value;
}

export function providerRef(value: unknown): ProviderRef {
  if (!isProviderRef(value)) {
    throw new Error("Invalid test ProviderRef fixture.");
  }
  return value;
}
