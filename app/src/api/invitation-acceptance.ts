export async function runInvitationAcceptance({ apiOrigin, token }: Readonly<{
  apiOrigin: string;
  token: string;
}>): Promise<string> {
  const response = await fetch(`${apiOrigin}/invite/${encodeURIComponent(token)}`, {
    method: "POST",
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "no-referrer"
  });
  if (!response.ok) throw new Error("Invitation acceptance did not return a credential.");
  return response.text();
}
