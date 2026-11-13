import { useLayoutEffect, useRef, type ReactNode } from "react";
import { measureCapHeight } from "./measure-cap-height";
import "./cap-aligned-symbol.css";

/** Aligns a normalized symbol to the first line's painted capital height. */
export function CapAlignedSymbol({ children }: Readonly<{ children: ReactNode }>) {
  const element = useRef<HTMLSpanElement>(null);
  const fontProbe = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!document.fonts) return undefined;
    const host = element.current!;
    const context = document.createElement("canvas").getContext("2d");
    function measure() {
      const height = measureCapHeight(context, getComputedStyle(host));
      if (height !== undefined && height > 0) host.style.setProperty("--symbol-cap-height", `${height}px`);
    }
    measure();
    document.fonts?.addEventListener("loadingdone", measure);
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    observer?.observe(host);
    observer?.observe(fontProbe.current!);
    return () => {
      observer?.disconnect();
      document.fonts?.removeEventListener("loadingdone", measure);
    };
  }, []);
  return <span ref={element} className="cap-aligned-symbol"><span ref={fontProbe} className="cap-aligned-symbol__probe" aria-hidden="true">H</span><span className="cap-aligned-symbol__content">{children}</span></span>;
}
