import { requirePublicStringSchemaContract } from "./public-contract-source";

const JOB_CANCELLATION_OPERATION_REF_CONTRACT =
  requirePublicStringSchemaContract("JobCancellationOperationRef");

declare const jobCancellationOperationRefBrand: unique symbol;
export type JobCancellationOperationRef = string & {
  readonly [jobCancellationOperationRefBrand]: true;
};

export function isJobCancellationOperationRef(
  value: unknown
): value is JobCancellationOperationRef {
  return JOB_CANCELLATION_OPERATION_REF_CONTRACT.matches(value);
}

export function requireJobCancellationOperationRef(
  description: string,
  value: unknown
): JobCancellationOperationRef {
  if (!isJobCancellationOperationRef(value)) {
    throw new Error(
      `${description} must match the API JobCancellationOperationRef contract.`
    );
  }
  return value;
}
