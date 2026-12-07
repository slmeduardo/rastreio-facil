import { pipeline, type Readable, Transform } from "node:stream";

export const PIX_WEBHOOK_PATH = "/webhooks/pix";
export const PIX_WEBHOOK_BODY_LIMIT = 64 * 1024;

/**
 * `preParsing` hook of the webhook route only (see app-setup.ts): keeps a copy of the exact bytes in
 * `request.rawBody` for the signature, while the JSON parser reads them. The route `bodyLimit` still
 * applies: over it, Fastify stops reading and answers `413`.
 */
export function keepRawBody(
  request: object,
  _reply: unknown,
  payload: Readable,
  done: (error: null, payload: Readable) => void,
): void {
  const chunks: Buffer[] = [];
  const copy = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      chunks.push(chunk);
      callback(null, chunk);
    },
    flush(callback) {
      Object.assign(request, { rawBody: Buffer.concat(chunks) });
      callback();
    },
  });
  // Errors destroy `copy`, where the parser of Fastify listens for them.
  pipeline(payload, copy, () => {});
  done(null, copy);
}
