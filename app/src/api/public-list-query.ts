/** Checks signed list queries before transport using the selected operation’s parameter and byte limits. */
import { encodeQueryComponent } from "../protocol/query-component";
import { utf8ByteLength } from "../protocol/unicode";

/** Rejects noncanonical paths, unknown query fields and oversized requests before any signed read is sent. */
export function parseListRequestUrl<Cursor extends string>(
  url: string,
  options: {
    expectedPath: string;
    operation: Readonly<{ maxQueryBytes: number }>;
    allowedNames: readonly string[];
    defaultLimit: number;
    maxItems: number;
    isCursor: (value: unknown) => value is Cursor;
    label: string;
  }
): { url: URL; pagination: { limit: number; cursor?: Cursor } } {
  const parsed = new URL(url);
  if (parsed.pathname !== options.expectedPath || parsed.hash !== "") {
    throw new Error(
      `Signed ${options.label} request must target its contract route.`
    );
  }
  for (const name of parsed.searchParams.keys()) {
    if (!options.allowedNames.includes(name)) {
      throw new Error(
        `Signed ${options.label} request contains an unsupported query field.`
      );
    }
  }
  const canonicalQueryParts: string[] = [];
  for (const name of options.allowedNames) {
    const values = parsed.searchParams.getAll(name);
    if (values.length > 1) {
      throw new Error(
        `Signed ${options.label} request must not duplicate query fields.`
      );
    }
    if (values[0] !== undefined) {
      canonicalQueryParts.push(
        `${encodeQueryComponent(name)}=${encodeQueryComponent(values[0])}`
      );
    }
  }
  const canonicalSearch = canonicalQueryParts.length === 0
    ? ""
    : `?${canonicalQueryParts.join("&")}`;
  if (parsed.search !== canonicalSearch) {
    throw new Error(
      `Signed ${options.label} request must use canonical query encoding and order.`
    );
  }
  const limits = parsed.searchParams.getAll("limit");
  const cursors = parsed.searchParams.getAll("cursor");
  const limitText = limits[0];
  if (limitText !== undefined && !/^[1-9][0-9]*$/.test(limitText)) {
    throw new Error(`Signed ${options.label} request has an invalid limit.`);
  }
  const limit = limitText === undefined
    ? options.defaultLimit
    : Number(limitText);
  if (!Number.isInteger(limit) || limit > options.maxItems) {
    throw new Error(`Signed ${options.label} request has an invalid limit.`);
  }
  const cursor = cursors[0];
  if (cursor !== undefined && !options.isCursor(cursor)) {
    throw new Error(`Signed ${options.label} request has an invalid cursor.`);
  }
  if (utf8ByteLength(parsed.search.slice(1)) > options.operation.maxQueryBytes) {
    throw new Error(
      `Signed ${options.label} query exceeds the API contract query budget.`
    );
  }
  return {
    url: parsed,
    pagination: { limit, ...(cursor === undefined ? {} : { cursor }) }
  };
}

/** Builds one canonical bounded list path from endpoint-owned scope and pagination facts. */
export function buildListRequestPath<Cursor extends string>(options: {
  path: string;
  leadingQueryParts?: readonly string[];
  limit?: number | undefined;
  cursor?: Cursor | undefined;
  maximumLimit: number;
  maxQueryBytes: number;
  isCursor: (value: unknown) => value is Cursor;
  label: string;
}): `/${string}` {
  const queryParts = [...(options.leadingQueryParts ?? [])];
  if (options.limit !== undefined) {
    if (!Number.isInteger(options.limit) ||
      options.limit < 1 || options.limit > options.maximumLimit) {
      throw new Error(`${options.label} limit must match the API contract bounds.`);
    }
    queryParts.push(`limit=${encodeQueryComponent(String(options.limit))}`);
  }
  if (options.cursor !== undefined) {
    if (!options.isCursor(options.cursor)) {
      throw new Error(`${options.label} cursor must be an unpadded base64url token.`);
    }
    queryParts.push(`cursor=${encodeQueryComponent(options.cursor)}`);
  }
  if (queryParts.length === 0) return options.path as `/${string}`;
  const query = queryParts.join("&");
  if (utf8ByteLength(query) > options.maxQueryBytes) {
    throw new Error(`${options.label} query exceeds the API contract query budget.`);
  }
  return `${options.path}?${query}` as `/${string}`;
}
