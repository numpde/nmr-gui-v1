import { validateProjectRef } from "../generated/nmr-api/validator-validateProjectRef.js";
declare const PROJECT_REF_TYPE: unique symbol;

export type ProjectRef = string & {
  readonly [PROJECT_REF_TYPE]: true;
};

export function isProjectRef(value: unknown): value is ProjectRef {
  return validateProjectRef(value);
}
