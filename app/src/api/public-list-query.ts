/** Checks signed list queries before transport using the selected operation’s parameter and byte limits. */
import { encodeQueryComponent } from "../protocol/query-component";
import { utf8ByteLength } from "../protocol/unicode";
import type { PublicApiOperation } from "./public-contract-source";
import { isPositiveInteger } from "./public-operation-contract";

/** Rejects noncanonical paths, unknown query fields and oversized requests before any signed read is sent. */
export function parseListRequestUrl<Cursor extends string>(
  url: string,
  options: {
    expectedPath: string;
    operation: PublicApiOperation;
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
  const maxQueryBytes = options.operation["x-nmr-max-query-bytes"];
  if (
    !isPositiveInteger(maxQueryBytes) ||
    utf8ByteLength(parsed.search.slice(1)) > maxQueryBytes
  ) {
    throw new Error(
      `Signed ${options.label} query exceeds the API contract query budget.`
    );
  }
  return {
    url: parsed,
    pagination: { limit, ...(cursor === undefined ? {} : { cursor }) }
  };
}
