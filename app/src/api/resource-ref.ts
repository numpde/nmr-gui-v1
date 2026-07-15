export const RESOURCE_REF_PATTERN =
  "^[a-z][a-z0-9_]*:[A-Za-z0-9_.-]+(?![\\s\\S])";

const RESOURCE_REF_RE = new RegExp(RESOURCE_REF_PATTERN);
declare const RESOURCE_REF_TYPE: unique symbol;

export type ResourceRef = string & {
  readonly [RESOURCE_REF_TYPE]: true;
};

export function isResourceRef(value: unknown): value is ResourceRef {
  return typeof value === "string" && RESOURCE_REF_RE.test(value);
}

export function requireResourceRef(label: string, value: unknown): ResourceRef {
  if (!isResourceRef(value)) {
    throw new Error(`${label} must be a ResourceRef.`);
  }
  return value;
}
