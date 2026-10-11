/** Owns the once-per-user browser-session allowance, shared across pages and tabs. */
export type GuiUpdateUser = Readonly<{ apiOrigin: string; principalRef: string }>;

// TypeScript 5.7's DOM library predates the Cookie Store API. Declare only the
// operations this session allowance uses.
declare const cookieStore: {
  get(name: string): Promise<{ value: string } | null>;
  set(options: { name: string; value: string; path: string; sameSite: "strict" }): Promise<void>;
};

function sessionMarker(user: GuiUpdateUser): string {
  return `nmr-gui-update-notified-${encodeURIComponent(JSON.stringify([user.apiOrigin, user.principalRef]))}`;
}

export async function guiUpdateNoticeWasShown(user: GuiUpdateUser): Promise<boolean> {
  return (await cookieStore.get(sessionMarker(user)))?.value === "1";
}

/** A browser lock makes claiming and displaying atomic across same-origin tabs. */
export async function showGuiUpdateNoticeOnce(
  user: GuiUpdateUser,
  signal: AbortSignal,
  eligible: () => boolean,
  show: () => void
): Promise<void> {
  await navigator.locks.request(sessionMarker(user), { signal }, async () => {
    // document.cookie can lag behind another tab even after its lock releases.
    // Read and commit through the shared cookie service while holding the lock.
    if (await guiUpdateNoticeWasShown(user)) return;
    if (signal.aborted || !eligible()) return;
    // No expiry: the browser owns session lifetime. This marker contains no credential.
    await cookieStore.set({ name: sessionMarker(user), value: "1", path: "/", sameSite: "strict" });
    if (!await guiUpdateNoticeWasShown(user)) return;
    if (!signal.aborted && eligible()) show();
  });
}
