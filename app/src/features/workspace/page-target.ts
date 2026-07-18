export type PageTarget<Scope, Cursor extends string> = Readonly<{
  kind: "continuation";
  scope: Scope;
  cursor: Cursor;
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

export function pageTarget<Scope, Cursor extends string>(
  scope: Scope | undefined,
  cursor: Cursor | null | undefined
): PageTarget<Scope, Cursor> | undefined {
  return scope === undefined || cursor === null || cursor === undefined
    ? undefined
    : Object.freeze({ kind: "continuation", scope, cursor });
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
    candidate.cursor === published.cursor
    ? published
    : undefined;
}
