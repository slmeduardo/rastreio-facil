/*
 * Normalized provider errors. They never carry the provider's message, which may quote payer data
 * or credentials.
 */

/** The provider did not answer, or answered with a failure of its own. */
export class PixProviderUnavailableError extends Error {
  override readonly name = "PixProviderUnavailableError";

  constructor() {
    super("Pix provider unavailable");
  }
}

/** The provider refused the request. */
export class PixProviderRejectedError extends Error {
  override readonly name = "PixProviderRejectedError";

  constructor() {
    super("Pix provider rejected the request");
  }
}

/** The webhook is not signed by the provider, or the signature is too old. */
export class PixWebhookSignatureError extends Error {
  override readonly name = "PixWebhookSignatureError";

  constructor() {
    super("Invalid Pix webhook signature");
  }
}
