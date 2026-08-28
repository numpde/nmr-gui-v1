import {
  useId,
  useLayoutEffect,
  useRef,
  useState
} from "react";

import "./progressive-text.css";

const PREVIEW_LINE_COUNT = 3;
const REVEAL_LINE_COUNT = 12;

export function ProgressiveText({
  label,
  text
}: Readonly<{
  label: string;
  text: string;
}>) {
  const [visibleLineCount, setVisibleLineCount] = useState(PREVIEW_LINE_COUNT);
  const [hasMore, setHasMore] = useState(false);
  const contentElement = useRef<HTMLParagraphElement>(null);
  const contentId = useId();
  const expanded = visibleLineCount > PREVIEW_LINE_COUNT;

  useLayoutEffect(() => {
    setVisibleLineCount(PREVIEW_LINE_COUNT);
  }, [text]);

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
      setVisibleLineCount((current) => current + REVEAL_LINE_COUNT);
      return;
    }
    setHasMore(true);
    setVisibleLineCount(PREVIEW_LINE_COUNT);
  };

  return <div className="progressive-text">
    <p
      ref={contentElement}
      id={contentId}
      className="progressive-text__content"
      style={{ WebkitLineClamp: visibleLineCount }}
    >{text}</p>
    {hasMore || expanded ? (
      <button
        type="button"
        className="progressive-text__toggle"
        aria-label={`${hasMore ? "Show more" : "Show less"} of ${label}`}
        aria-controls={contentId}
        {...(hasMore ? {} : { "aria-expanded": true })}
        onClick={revealMoreOrCollapse}
      >{hasMore ? "More" : "Less"}</button>
    ) : null}
  </div>;
}
