import { validateProjectDescription } from "../generated/nmr-api/validator-validateProjectDescription.js";

export function isProjectDescription(value: unknown): value is string {
  return validateProjectDescription(value);
}
