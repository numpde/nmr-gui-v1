import { schema as conditionCodeSchema } from "../generated/nmr-api/schema-ExecutionAttemptConditionCode";

// Generation admits the API catalog before publishing these typed facts.
const explanations = Object.values(conditionCodeSchema.providerConditions.conditions)
  .map(entry => Object.freeze({ ...entry }));

export const PROVIDER_CONDITION_CATALOG = Object.freeze({
  get: (code: string) => explanations.find(entry => entry.code === code)
});
