import {
  isJobSpecification,
  type JobSpecification
} from "../../../src/api/job-specification";

export function testJobSpecification(value: string): JobSpecification {
  if (!isJobSpecification(value)) {
    throw new Error("Invalid JobSpecification test fixture.");
  }
  return value;
}
