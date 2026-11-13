/** The painted capital height can differ from a browser's CSS cap metric. */
export function measureCapHeight(context: CanvasRenderingContext2D | null, font: CSSStyleDeclaration): number | undefined {
  if (context === null) return undefined;
  context.font = `${font.fontStyle} ${font.fontWeight} ${font.fontSize} ${font.fontFamily}`;
  const cap = context.measureText("H");
  return cap.actualBoundingBoxAscent - cap.actualBoundingBoxDescent;
}
