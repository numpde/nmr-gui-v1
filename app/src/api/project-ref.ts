import {
  requireBoundedPublicStringSchemaContract
} from "./public-contract-source";

const PROJECT_REF_CONTRACT =
  requireBoundedPublicStringSchemaContract("ProjectRef");
declare const PROJECT_REF_TYPE: unique symbol;

export type ProjectRef = string & {
  readonly [PROJECT_REF_TYPE]: true;
};

export function isProjectRef(value: unknown): value is ProjectRef {
  return PROJECT_REF_CONTRACT.matches(value);
}
