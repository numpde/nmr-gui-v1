/** A fixed, non-sensitive request-input message that may be shown to the user. */
export class RequestInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RequestInputError";
  }
}
