/** Owns exact refresh and continuation capabilities for paginated reads. */

export type PageTarget<Scope, Cursor extends string> = Readonly<{
  kind: "continuation";
  scope: Scope;
  cursor: Cursor;
  consumedCursors: readonly Cursor[];
}>;

export type RefreshTarget<Scope> = Readonly<{
  kind: "refresh";
  scope: Scope;
}>;

export type ReadTarget<Scope, Cursor extends string> =
  | RefreshTarget<Scope>
  | PageTarget<Scope, Cursor>;

export function refreshTarget<Scope>(scope: Scope): RefreshTarget<Scope> {
  return Object.freeze({ kind: "refresh", scope });
}

/** Publish a continuation together with the cursor lineage that authorizes it. */
export function pageTarget<Scope, Cursor extends string>(
  scope: Scope | undefined,
  cursor: Cursor | null | undefined,
  consumedCursors: readonly Cursor[]
): PageTarget<Scope, Cursor> | undefined {
  return scope === undefined || cursor === null || cursor === undefined
    ? undefined
    : Object.freeze({
        kind: "continuation",
        scope,
        cursor,
        consumedCursors: Object.freeze([...consumedCursors])
      });
}

/**
 * Advance successful page history, rejecting a cursor that would revisit an
 * already consumed page. A full refresh starts a new lineage.
 */
export function advanceCursorHistory<Cursor extends string>(
  previous: readonly Cursor[],
  requestedCursor: Cursor | undefined,
  nextCursor: Cursor | null
): readonly Cursor[] | undefined {
  const consumed = requestedCursor === undefined
    ? []
    : [...previous, requestedCursor];
  return nextCursor !== null && consumed.includes(nextCursor)
    ? undefined
    : Object.freeze(consumed);
}

export function admitReadTarget<Scope, Cursor extends string>(
  publishedPage: PageTarget<Scope, Cursor> | undefined,
  currentScope: Scope,
  candidate: ReadTarget<Scope, Cursor>,
  running: boolean,
  sameScope: (left: Scope, right: Scope) => boolean
): ReadTarget<Scope, Cursor> | undefined {
  if (running || !sameScope(candidate.scope, currentScope)) return undefined;
  return candidate.kind === "refresh"
    ? refreshTarget(currentScope)
    : admitPageTarget(publishedPage, currentScope, candidate, sameScope);
}

function admitPageTarget<Scope, Cursor extends string>(
  published: PageTarget<Scope, Cursor> | undefined,
  currentScope: Scope,
  candidate: PageTarget<Scope, Cursor>,
  sameScope: (left: Scope, right: Scope) => boolean
): PageTarget<Scope, Cursor> | undefined {
  return published !== undefined &&
    sameScope(published.scope, currentScope) &&
    sameScope(candidate.scope, published.scope) &&
    candidate.cursor === published.cursor &&
    sameCursorHistory(candidate.consumedCursors, published.consumedCursors)
    ? published
    : undefined;
}

function sameCursorHistory<Cursor extends string>(
  left: readonly Cursor[],
  right: readonly Cursor[]
): boolean {
  return left.length === right.length &&
    left.every((cursor, index) => cursor === right[index]);
}
