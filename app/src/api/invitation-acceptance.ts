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
    /**
     * @displayWhen The invitation request rejects before an HTTP response is available.
     * @evidence A transport rejection cannot establish whether the API accepted or consumed the invitation.
     */
    throw new InvitationAcceptanceError(
      "No credential was received because the request failed. The API may have accepted the invitation. Check your connection before retrying “Activate”. Each accepted request is recorded as an invitation use."
    );
  }
  if (!response.ok) {
    /**
     * @displayWhen The invitation endpoint returns an unsuccessful HTTP response.
     * @evidence Only the received status is known; a server error does not establish the acceptance outcome.
     */
    throw new InvitationAcceptanceError(response.status >= 500
      ? `The API reported a server error (HTTP ${response.status}). Invitation acceptance is unconfirmed. Try again later. Each accepted request is recorded as an invitation use.`
      : `The API did not deliver a credential (HTTP ${response.status}). Ask the sender to check whether this invitation is still valid before retrying.`
    );
  }
  try {
    return await response.text();
  } catch {
    /**
     * @displayWhen An accepted invitation response cannot be read.
     * @evidence HTTP success confirms acceptance, but response-body failure leaves the credential document unavailable.
     */
    throw new InvitationAcceptanceError(
      "The API accepted the invitation, but the credential response could not be read. Retry “Activate” to request the same credential. The API rechecks the invitation and records each accepted request as an invitation use."
    );
  }
}
