export class InvitationAcceptanceError extends Error {}

export async function runInvitationAcceptance({ apiOrigin, token }: Readonly<{
  apiOrigin: string;
  token: string;
}>): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`${apiOrigin}/invite/${encodeURIComponent(token)}`, {
      method: "POST",
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "no-referrer"
    });
  } catch {
    // The API may have recorded an invitation use even if the response was lost.
    throw new InvitationAcceptanceError(
      "No credential was received because the request failed. The API may have accepted the invitation. Check your connection before retrying “Activate”. Each accepted request is recorded as an invitation use."
    );
  }
  if (!response.ok) {
    throw new InvitationAcceptanceError(response.status >= 500
      ? `The API reported a server error (HTTP ${response.status}). Invitation acceptance is unconfirmed. Try again later. Each accepted request is recorded as an invitation use.`
      : `The API did not deliver a credential (HTTP ${response.status}). Ask the sender to check whether this invitation is still valid before retrying.`
    );
  }
  try {
    return await response.text();
  } catch {
    // HTTP success establishes acceptance even if the credential body is unreadable.
    throw new InvitationAcceptanceError(
      "The API accepted the invitation, but the credential response could not be read. Retry “Activate” to request the same credential. The API rechecks the invitation and records each accepted request as an invitation use."
    );
  }
}
