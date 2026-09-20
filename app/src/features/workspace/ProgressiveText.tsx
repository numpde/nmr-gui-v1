import { SymbolButton } from "../../ui/SymbolButton";
import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState
} from "react";

import "./progressive-text.css";

const PRESENTATIONS = {
  body: { previewLineCount: 3, revealLineCount: 12 },
  "card-heading": { previewLineCount: 2, revealLineCount: 6 }
} as const;

type ProgressiveTextPresentation = keyof typeof PRESENTATIONS;

export function ProgressiveText({
  label,
  presentation = "body",
  text
}: Readonly<{
  label: string;
  presentation?: ProgressiveTextPresentation;
  text: string;
}>) {
  const { previewLineCount, revealLineCount } = PRESENTATIONS[presentation];
  const [visibleLineCount, setVisibleLineCount] = useState<number>(
    previewLineCount
  );
  const [hasMore, setHasMore] = useState(false);
  const contentElement = useRef<HTMLElement | null>(null);
  const setContentElement = useCallback((element: HTMLElement | null) => {
    contentElement.current = element;
  }, []);
  const contentId = useId();
  const expanded = visibleLineCount > previewLineCount;

  useLayoutEffect(() => {
    setVisibleLineCount(previewLineCount);
  }, [previewLineCount, text]);

  useLayoutEffect(() => {
    const element = contentElement.current;
    if (element === null) return;
    const measureOverflow = () => {
      setHasMore(element.scrollHeight > element.clientHeight + 1);
    };
    measureOverflow();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measureOverflow);
    observer.observe(element);
    return () => observer.disconnect();
  }, [text, visibleLineCount]);

  const revealMoreOrCollapse = () => {
    if (hasMore) {
      setVisibleLineCount((current) => current + revealLineCount);
      return;
    }
    setHasMore(true);
    setVisibleLineCount(previewLineCount);
  };

  return <div className="progressive-text">
    {presentation === "card-heading" ? (
      <strong
        ref={setContentElement}
        id={contentId}
        className="progressive-text__content"
        style={{ WebkitLineClamp: visibleLineCount }}
      >{text}</strong>
    ) : (
      <p
        ref={setContentElement}
        id={contentId}
        className="progressive-text__content"
        style={{ WebkitLineClamp: visibleLineCount }}
      >{text}</p>
    )}
    {hasMore || expanded ? (
      <SymbolButton
        label={`${hasMore ? "Show more" : "Show less"} of ${label}`}
        symbol={hasMore ? "↓" : "↑"}
        className="progressive-text__toggle"
        aria-controls={contentId}
        aria-expanded={expanded}
        disabled={false}
        busy={false}
        onClick={revealMoreOrCollapse}
      />
    ) : null}
  </div>;
}
