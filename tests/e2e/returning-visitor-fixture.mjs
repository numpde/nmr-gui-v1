// Unrelated workspace scenarios start after the visitor has seen the welcome.
// First-visit behavior is exercised separately with an unseeded browser profile.
export async function seedRecentlySeenWelcome(page) {
  await page.addInitScript(() => {
    if ((location.pathname === "/" || location.pathname === "/v1b" || location.pathname === "/v1b/") &&
        localStorage.getItem("nmr-gui:welcome-shown-at") === null) {
      localStorage.setItem("nmr-gui:welcome-shown-at", String(Date.now()));
    }
  });
}
