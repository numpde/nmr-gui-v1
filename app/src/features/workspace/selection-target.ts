type SelectionScalar = string | null;

/** A selection captured with the exact request scope in which it was made. */
export type SelectionTarget<Scope, Selection extends SelectionScalar> = Readonly<{
  scope: Scope;
  selection: Selection;
}>;

export function selectionTarget<Scope, Selection extends SelectionScalar>(
  scope: Scope,
  selection: Selection
): SelectionTarget<Scope, Selection> {
  return Object.freeze({ scope, selection });
}

export function admitSelectionTarget<Scope, Selection extends SelectionScalar>(
  published: SelectionTarget<Scope, Selection> | undefined,
  currentScope: Scope,
  candidate: SelectionTarget<Scope, Selection>,
  sameScope: (left: Scope, right: Scope) => boolean
): SelectionTarget<Scope, Selection> | undefined {
  return published !== undefined &&
    sameScope(published.scope, currentScope) &&
    sameScope(candidate.scope, published.scope) &&
    candidate.selection === published.selection
    ? published
    : undefined;
}
