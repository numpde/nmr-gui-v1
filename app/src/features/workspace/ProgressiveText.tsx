import { DisclosureButton } from "../../ui/DisclosureButton";
import Markdown, { type Components } from "react-markdown";
import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState
} from "react";

import "./progressive-text.css";
import { progressiveDisclosureLabel } from "../../ui/disclosure-presentation";

const PRESENTATIONS = {
  body: { previewLineCount: 3, revealLineCount: 12 },
  failure: { previewLineCount: 10, revealLineCount: 12 },
  "card-heading": { previewLineCount: 2, revealLineCount: 6 }
} as const;

const MARKDOWN_COMPONENTS: Components = {
  a: ({ children, href, title }) => {
    if (!href) return <>{children}</>;
    if (href.startsWith("#") || /^mailto:/i.test(href)) return <a href={href} title={title}>{children}</a>;
    return <a href={href} target="_blank" rel="noopener noreferrer"
      aria-description="Opens in a new tab" title={title ?? "Opens in a new tab"}>{children}</a>;
  }
};

type ProgressiveTextPresentation = keyof typeof PRESENTATIONS;

export function ProgressiveText({
  label,
  format = "plain",
  presentation = "body",
  text
}: Readonly<{
  label: string;
  format?: "plain" | "markdown";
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
    ) : format === "markdown" ? (
      <div
        ref={setContentElement}
        id={contentId}
        className="progressive-text__content progressive-text__markdown"
        style={{ WebkitLineClamp: visibleLineCount }}
      ><Markdown skipHtml components={MARKDOWN_COMPONENTS}>{text}</Markdown></div>
    ) : (
      <p
        ref={setContentElement}
        id={contentId}
        className="progressive-text__content"
        style={{ WebkitLineClamp: visibleLineCount }}
      >{text}</p>
    )}
    {hasMore || expanded ? (
      <DisclosureButton
        label={progressiveDisclosureLabel(hasMore, label)}
        action={hasMore ? "expand" : "collapse"}
        contentId={contentId}
        expanded={expanded}
        onClick={revealMoreOrCollapse}
      />
    ) : null}
  </div>;
}
