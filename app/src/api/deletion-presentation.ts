/**
 * @displayWhen A Job deletion retry is denied after earlier uncertainty, or an Upload deletion reports a missing resource.
 * @evidence The deletion contracts make deleted and inaccessible resources indistinguishable in these responses and direct users to stop retrying.
 */
export const UNCONFIRMED_DELETION_STOP_RETRY_MESSAGE = "We can’t confirm whether deletion succeeded: the item may already be deleted or unavailable. Stop retrying this deletion. If you need confirmation, contact the server administrator.";
