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
