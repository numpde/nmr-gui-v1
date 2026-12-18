import { malformedSignedReadFailure, type SignedReadFailure } from "../../api/signed-read-failure";
import type { ReadRejection } from "./read-update";
import { sameResourceValue } from "./resource-observation";
import { advanceCursorHistory } from "./page-target";

/** Keep accepted content identity independently of request and pagination metadata. */
export function reconcileResourceValue<Value>(accepted: Value, candidate: Value): Value {
  return sameResourceValue(accepted, candidate) ? accepted : candidate;
}

export function reconcileResourceRecords<Item>(
  accepted: readonly Item[], candidate: readonly Item[], key: (item: Item) => string
): readonly Item[] {
  const previous = new Map(accepted.map(item => [key(item), item]));
  const items = candidate.map(item => {
    const old = previous.get(key(item));
    return old === undefined ? item : reconcileResourceValue(old, item);
  });
  return items.length === accepted.length && items.every((item, index) => item === accepted[index])
    ? accepted : items;
}

export type RevalidatedPage<Item, Cursor> = Readonly<{
  items: readonly Item[];
  nextCursor: Cursor | null;
  cursorHistory: readonly Cursor[];
}>;

/** Stage a fresh loaded window, retaining row coverage if page sizes change. */
export function createResourcePageRevalidation<Item, Cursor extends string>(
  previousPages: number, key: (item: Item) => string, minimumItems = 0
) {
  let items: readonly Item[] = [];
  let history: readonly Cursor[] = [];
  let cursor: Cursor | undefined;
  let pages = 0;
  const refs = new Set<string>();
  return {
    accept(page: Readonly<{ items: readonly Item[]; nextCursor: Cursor | null }>):
      | Readonly<{ kind: "continue"; cursor: Cursor }>
      | Readonly<{ kind: "complete"; page: RevalidatedPage<Item, Cursor> }>
      | Readonly<{ kind: "rejected"; rejection: ReadRejection }> {
      const nextHistory = advanceCursorHistory(history, cursor, page.nextCursor);
      if (nextHistory === undefined || page.items.some(item => refs.has(key(item))) ||
          new Set(page.items.map(key)).size !== page.items.length) return { kind: "rejected", rejection: {
            cause: "aggregation-conflict", responseStatus: 200,
            message: "Refresh could not complete because the service repeated list data. Try refreshing again."
          } };
      page.items.forEach(item => refs.add(key(item)));
      items = [...items, ...page.items]; history = nextHistory; pages += 1;
      if (page.nextCursor !== null && (pages < previousPages || items.length < minimumItems)) {
        if (pages >= previousPages + minimumItems) return { kind: "rejected", rejection: {
          cause: "aggregation-conflict", responseStatus: 200,
          message: "We couldn’t finish refreshing the list. The previous list is still shown. Try refreshing again."
        } };
        cursor = page.nextCursor;
        return { kind: "continue", cursor };
      }
      return { kind: "complete", page: { items, nextCursor: page.nextCursor, cursorHistory: history } };
    }
  };
}

type ListResult<Response> = SignedReadFailure | { status: "success"; httpStatus: 200; response: Response };

/** Keep the original response for evidence while settling only the complete refresh. */
export function acceptResourcePage<
  Item, Cursor extends string, Field extends string,
  Response extends Record<Field, readonly Item[]> & { nextCursor: Cursor | null }
>(
  read: ReturnType<typeof createResourcePageRevalidation<Item, Cursor>> | undefined,
  incoming: ListResult<Response>,
  field: Field,
  continueWith: (cursor: Cursor) => void,
  matchesScope: (response: Response) => boolean = () => true
): { result: ListResult<Response>; revalidation: ResourceRevalidation<Cursor> } | undefined {
  if (!read || incoming.status !== "success" || !matchesScope(incoming.response)) {
    return { result: incoming, revalidation: {} };
  }

  const { response } = incoming;
  const decision = read.accept({ items: response[field], nextCursor: response.nextCursor });
  if (decision.kind === "continue") {
    continueWith(decision.cursor);
    return undefined;
  }
  if (decision.kind === "rejected") return {
    result: malformedSignedReadFailure(incoming.httpStatus, decision.rejection.message),
    revalidation: { rejection: decision.rejection }
  };

  const { items, nextCursor, cursorHistory } = decision.page;
  return {
    result: { ...incoming, response: { ...response, [field]: items, nextCursor } },
    revalidation: { cursorHistory }
  };
}

/** Finish each signed request's evidence before allocating the next page's request. */
export async function executeResourcePageRevalidation<Cursor>(
  initialCursor: Cursor | undefined,
  ownsRead: () => boolean,
  execute: (cursor: Cursor | undefined, continueWith: (cursor: Cursor) => void) => Promise<void>
): Promise<void> {
  let cursor = initialCursor;
  while (ownsRead()) {
    let continuation: { cursor: Cursor } | undefined;
    await execute(cursor, next => { continuation = { cursor: next }; });
    if (continuation === undefined) return;
    cursor = continuation.cursor;
  }
}

export type ResourceRevalidation<Cursor> = Readonly<{ cursorHistory?: readonly Cursor[]; rejection?: ReadRejection }>;
