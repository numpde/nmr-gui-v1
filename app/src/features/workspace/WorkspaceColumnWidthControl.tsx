import { useCallback, useLayoutEffect, type RefObject } from "react";

import { NumericPreferenceControl } from "../../ui/NumericPreferenceControl";
import type { ScopedPreferenceScope } from "../../ui/scoped-integer-preference";
import {
  normalizeWorkspaceColumnWidth,
  useWorkspaceColumnWidth,
  WORKSPACE_COLUMN_WIDTH_MAXIMUM,
  WORKSPACE_COLUMN_WIDTH_MINIMUM
} from "../../ui/workspace-column-width-preference";

const COLUMN_WIDTH_COARSE_STEP = 2;
const COLUMN_WIDTH_DRAG_PIXELS_PER_STEP = 12;
const COLUMN_WIDTH_PROPERTY = "--column-workspace-column-width";

export function WorkspaceColumnWidthControl({
  scope,
  viewport,
  beforeWidthChange
}: Readonly<{
  scope: ScopedPreferenceScope;
  viewport: RefObject<HTMLElement | null>;
  beforeWidthChange: () => void;
}>) {
  const [width, setWidth, commitPendingWidth] = useWorkspaceColumnWidth(scope);
  const applyWidth = useCallback((nextWidth: number) => {
    beforeWidthChange();
    setWidth(nextWidth);
  }, [beforeWidthChange, setWidth]);

  useLayoutEffect(() => {
    const target = viewport.current;
    if (target === null) return;
    target.style.setProperty(COLUMN_WIDTH_PROPERTY, `${width}rem`);
  }, [viewport, width]);

  useLayoutEffect(() => {
    const target = viewport.current;
    if (target === null) return;
    return () => {
      target.style.removeProperty(COLUMN_WIDTH_PROPERTY);
    };
  }, [viewport]);

  return <NumericPreferenceControl
    value={width}
    minimum={WORKSPACE_COLUMN_WIDTH_MINIMUM}
    maximum={WORKSPACE_COLUMN_WIDTH_MAXIMUM}
    coarseStep={COLUMN_WIDTH_COARSE_STEP}
    dragPixelsPerStep={COLUMN_WIDTH_DRAG_PIXELS_PER_STEP}
    orientation="horizontal"
    label="Column width"
    ariaValueText={`${width} rem`}
    title="Change column width: scroll or drag"
    normalize={normalizeWorkspaceColumnWidth}
    onChange={applyWidth}
    onCommit={commitPendingWidth}
  >
    <ColumnWidthIcon />
  </NumericPreferenceControl>;
}

function ColumnWidthIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24">
    <path d="M8 5H5v14h3M16 5h3v14h-3M3 12h18M3 12l2-2M3 12l2 2M21 12l-2-2M21 12l-2 2" />
  </svg>;
}
