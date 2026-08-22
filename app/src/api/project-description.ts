import {
  requirePublicStringExclusionContract
} from "./public-contract-source";

const CONTRACT = requirePublicStringExclusionContract("ProjectDescription");

export function isProjectDescription(value: unknown): value is string {
  return CONTRACT.matches(value);
}
