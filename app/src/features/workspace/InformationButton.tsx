import { useContext } from "react";
import { HelpNotificationContext } from "../../ui/use-notification-queue";
import "./information-button.css";

/** Reveals requested help through the page's shared notification host. */
export function InformationButton({
  description,
  href,
  label
}: Readonly<{
  description: string;
  href?: string | undefined;
  label: string;
}>) {
  const showHelp = useContext(HelpNotificationContext);
  const title = `About ${label}`;
  return <button
    type="button"
    className="column-information__trigger"
    aria-label={title}
    title={title}
    onClick={event => {
      // Touch activation does not focus buttons in every browser.
      event.currentTarget.focus({ preventScroll: true });
      showHelp({ title, description, href });
    }}
  >
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="6.25" />
      <path d="M8 7v4" />
      <circle className="column-information__dot" cx="8" cy="4.75" r="0.75" />
    </svg>
  </button>;
}
