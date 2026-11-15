import { Dialog } from "@base-ui/react/dialog";
import { useEffect, useRef, useState } from "react";
import Markdown from "react-markdown";

import { readStoredPreference, writeStoredPreference } from "./preference-storage";
import welcome from "./welcome.md?raw";
import "./welcome-dialog.css";

const WELCOME_DIALOG_SHOWN_KEY = "nmr-gui:welcome-shown-at";
const WELCOME_DIALOG_DISMISSED_KEY = "nmr-gui:welcome-dismissed";
const WELCOME_DIALOG_MANUAL_KEY = "nmr-gui:welcome-manually-opened";
const WELCOME_DIALOG_INTERVAL_MS = 60 * 60 * 1000;

function welcomeWasShownRecently(now: number): boolean {
  const stored = readStoredPreference(WELCOME_DIALOG_SHOWN_KEY);
  if (stored === null || !/^\d+$/.test(stored)) return false;
  const shownAt = Number(stored);
  return Number.isSafeInteger(shownAt) && shownAt <= now && now - shownAt < WELCOME_DIALOG_INTERVAL_MS;
}

export type WelcomeEligibility = Readonly<{
  hasCredentials: boolean;
  loginStarted: boolean;
}>;

export function WelcomeDialog({ apiOrigin, eligibility, manualOpen, onClose }: Readonly<{
  apiOrigin: string;
  eligibility?: WelcomeEligibility | undefined;
  manualOpen: boolean;
  onClose: () => void;
}>) {
  const [open, setOpen] = useState(false);
  const decided = useRef(false);

  useEffect(() => {
    if (!manualOpen) return;
    decided.current = true;
    writeStoredPreference(WELCOME_DIALOG_MANUAL_KEY, "yes");
    setOpen(true);
  }, [manualOpen]);

  useEffect(() => {
    if (eligibility === undefined) return;
    if (decided.current) return;
    decided.current = true;
    if (readStoredPreference(WELCOME_DIALOG_MANUAL_KEY) === "yes") return;
    if (eligibility.hasCredentials && readStoredPreference(WELCOME_DIALOG_DISMISSED_KEY) === "yes") return;
    if (eligibility.loginStarted) return;
    const now = Date.now();
    if (welcomeWasShownRecently(now)) return;
    writeStoredPreference(WELCOME_DIALOG_SHOWN_KEY, String(now));
    setOpen(true);
  }, [eligibility]);

  return <Dialog.Root open={open} onOpenChange={(nextOpen) => {
    if (!nextOpen) {
      writeStoredPreference(WELCOME_DIALOG_DISMISSED_KEY, "yes");
      onClose();
    }
    setOpen(nextOpen);
  }}>
    <Dialog.Portal>
      <Dialog.Backdrop className="welcome-dialog__backdrop" />
      <Dialog.Viewport className="welcome-dialog__viewport">
        <Dialog.Popup className="welcome-dialog__popup">
          <Dialog.Title className="welcome-dialog__title">Welcome</Dialog.Title>
          <Markdown skipHtml components={{ a: ({ href, children }) => {
            const opensNewTab = href?.startsWith("mailto:") !== true;
            return <a
              href={href === "/.well-known/api-catalog" ? `${apiOrigin}${href}` : href}
              target={opensNewTab ? "_blank" : undefined}
              rel={opensNewTab ? "noopener noreferrer" : undefined}
              aria-label={opensNewTab ? `${String(children)} (opens in a new tab)` : undefined}>{children}</a>;
          } }}>{welcome}</Markdown>
          <Dialog.Close className="welcome-dialog__close">Continue</Dialog.Close>
        </Dialog.Popup>
      </Dialog.Viewport>
    </Dialog.Portal>
  </Dialog.Root>;
}
