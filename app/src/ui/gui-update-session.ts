/** Owns the once-per-user browser-session allowance, shared across pages and tabs. */
export type GuiUpdateUser = Readonly<{ apiOrigin: string; principalRef: string }>;

function sessionMarker(user: GuiUpdateUser): string {
  return `nmr-gui-update-notified-${encodeURIComponent(JSON.stringify([user.apiOrigin, user.principalRef]))}`;
}

export function guiUpdateNoticeWasShown(user: GuiUpdateUser): boolean {
  const marker = `${sessionMarker(user)}=1`;
  return document.cookie.split(";").some(entry => entry.trim() === marker);
}

/** A browser lock makes claiming and displaying atomic across same-origin tabs. */
export async function showGuiUpdateNoticeOnce(
  user: GuiUpdateUser,
  signal: AbortSignal,
  eligible: () => boolean,
  show: () => void
): Promise<void> {
  await navigator.locks.request(sessionMarker(user), { signal }, () => {
    if (signal.aborted || !eligible() || guiUpdateNoticeWasShown(user)) return;
    // No expiry: the browser owns session lifetime. This marker contains no credential.
    document.cookie = `${sessionMarker(user)}=1; Path=/; SameSite=Strict${location.protocol === "https:" ? "; Secure" : ""}`;
    if (guiUpdateNoticeWasShown(user)) show();
  });
}
