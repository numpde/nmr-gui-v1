import { validateProjectDescription } from "./generated/validators.js";

export function isProjectDescription(value: unknown): value is string {
  return validateProjectDescription(value);
}
