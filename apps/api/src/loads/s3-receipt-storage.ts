import { AwsClient } from "aws4fetch";
import { ObjectExistsError, ReceiptStorage } from "./receipt-storage.js";

/** Each S3 call is aborted after 20 s (part 15). */
export const S3_REQUEST_TIMEOUT_MS = 20_000;
/** Cap for reading an S3 XML error body when deciding what a `404` means. */
const S3_ERROR_BODY_MAX_BYTES = 8 * 1024;

export interface S3ReceiptStorageOptions {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Tests only, to exercise the timeout without waiting 20 s. */
  timeoutMs?: number;
}

/** Error of one S3 operation: HTTP status or transport failure, never the credentials. */
class S3Error extends Error {
  constructor(operation: string, detail: string) {
    super(`S3 ${operation} failed: ${detail}`);
    this.name = "S3Error";
  }
}

/**
 * Receipt photos in a private S3-compatible bucket (`RECEIPT_STORAGE=s3`, part 15): SigV4 via
 * `aws4fetch` over `fetch`, path-style `{S3_ENDPOINT}/{S3_BUCKET}/{key}`.
 * - `put` sends `Content-Type: image/jpeg` and `If-None-Match: *`; an existing key (`412`) throws
 *   `ObjectExistsError` and is never overwritten.
 * - `get` returns `null` on `404` only when the XML body says `NoSuchKey`; `delete` accepts that
 *   same `404` (idempotent retention retries). Any other `404` (such as `NoSuchBucket`) is an error.
 * - Redirects are not followed (`redirect: "manual"`): any 3xx is an error.
 * - Every call has a 20 s timeout, including reading the response body; errors never include the
 *   secret key or the signature, and only a capped prefix of an error body is read to find its code.
 * The bucket is private and owned by the operator: this class never makes an object public.
 */
export class S3ReceiptStorage extends ReceiptStorage {
  private readonly endpoint: string;
  private readonly bucket: string;
  private readonly client: AwsClient;
  private readonly timeoutMs: number;

  constructor(options: S3ReceiptStorageOptions) {
    super();
    this.endpoint = options.endpoint.replace(/\/+$/, "");
    this.bucket = options.bucket;
    this.timeoutMs = options.timeoutMs ?? S3_REQUEST_TIMEOUT_MS;
    this.client = new AwsClient({
      accessKeyId: options.accessKeyId,
      secretAccessKey: options.secretAccessKey,
      service: "s3",
      region: options.region,
      retries: 0,
    });
  }

  async put(key: string, photo: Buffer): Promise<void> {
    const response = await this.fetch("PUT", key, {
      body: new Uint8Array(photo),
      headers: { "Content-Type": "image/jpeg", "If-None-Match": "*" },
    });
    await this.discard(response);
    if (response.status === 412) {
      throw new ObjectExistsError("object already exists (412)");
    }
    if (!response.ok) {
      throw new S3Error("PUT", `status ${response.status}`);
    }
  }

  async get(key: string): Promise<Buffer | null> {
    const response = await this.fetch("GET", key);
    if (response.status === 404) {
      if (await this.isNoSuchKey("GET", response)) return null;
      throw new S3Error("GET", "status 404");
    }
    if (!response.ok) {
      await this.discard(response);
      throw new S3Error("GET", `status ${response.status}`);
    }
    try {
      return Buffer.from(await response.arrayBuffer());
    } catch {
      throw new S3Error("GET", "response body failed");
    }
  }

  async delete(key: string): Promise<void> {
    const response = await this.fetch("DELETE", key);
    if (response.status === 404) {
      if (await this.isNoSuchKey("DELETE", response)) return;
      throw new S3Error("DELETE", "status 404");
    }
    await this.discard(response);
    if (!response.ok) {
      throw new S3Error("DELETE", `status ${response.status}`);
    }
  }

  private async fetch(operation: string, key: string, init: RequestInit = {}): Promise<Response> {
    const url = this.objectUrl(key);
    try {
      return await this.client.fetch(url, {
        ...init,
        method: operation,
        redirect: "manual",
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      // Transport errors can carry request details; keep only the operation in the message.
      throw new S3Error(operation, "request failed");
    }
  }

  /** `404` only means a missing key when the XML error code is `NoSuchKey`. */
  private async isNoSuchKey(operation: string, response: Response): Promise<boolean> {
    const body = await this.readErrorBody(operation, response);
    return /<Code>\s*NoSuchKey\s*<\/Code>/.test(body);
  }

  /** Reads at most 8 KiB of an error body; a failed read is still an S3 failure. */
  private async readErrorBody(operation: string, response: Response): Promise<string> {
    const body = response.body;
    if (body === null) return "";
    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (total < S3_ERROR_BODY_MAX_BYTES) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value === undefined) continue;
        const remaining = S3_ERROR_BODY_MAX_BYTES - total;
        chunks.push(value.byteLength > remaining ? value.subarray(0, remaining) : value);
        total += Math.min(value.byteLength, remaining);
        if (value.byteLength > remaining) break;
      }
    } catch {
      throw new S3Error(operation, "response body failed");
    } finally {
      await reader.cancel().catch(() => undefined);
    }
    return Buffer.concat(chunks).toString("utf8");
  }

  private objectUrl(key: string): string {
    const encodedKey = key
      .split("/")
      .map((segment) => encodeURIComponent(segment))
      .join("/");
    return `${this.endpoint}/${encodeURIComponent(this.bucket)}/${encodedKey}`;
  }

  private async discard(response: Response): Promise<void> {
    try {
      await response.body?.cancel();
    } catch {
      // The status is what matters; a body that cannot be cancelled changes nothing.
    }
  }
}
