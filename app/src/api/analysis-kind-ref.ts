import { requireBoundedPublicStringSchemaContract } from "./public-contract-source";

declare const ANALYSIS_KIND_REF_TYPE: unique symbol;

const ANALYSIS_KIND_REF_CONTRACT =
  requireBoundedPublicStringSchemaContract("AnalysisKindRef");

export type AnalysisKindRef = string & {
  readonly [ANALYSIS_KIND_REF_TYPE]: true;
};

export function isAnalysisKindRef(value: unknown): value is AnalysisKindRef {
  return ANALYSIS_KIND_REF_CONTRACT.matches(value);
}
