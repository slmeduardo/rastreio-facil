import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { S3ReceiptStorage } from "./s3-receipt-storage.js";

const BUCKET = "photos";
const ACCESS_KEY_ID = "AKIATESTACCESSKEY";
const SECRET_ACCESS_KEY = "test-secret-access-key-never-echoed";
const REGION = "auto";

interface StoredObject {
  body: Buffer;
  contentType: string | undefined;
}

interface RecordedRequest {
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
}

const objects = new Map<string, StoredObject>();
const requests: RecordedRequest[] = [];
let failWithStatus: number | undefined;
let delayMs = 0;
let server: Server;
let endpoint: string;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readBody(request: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => resolve(Buffer.concat(chunks)));
    request.on("error", reject);
  });
}

function status(response: ServerResponse, code: number, body: Buffer | string = ""): void {
  response.statusCode = code;
  response.end(body);
}

async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const method = request.method ?? "GET";
  const url = request.url ?? "/";
  requests.push({ method, url, headers: { ...request.headers } });
  const authorization = String(request.headers.authorization ?? "");
  const signed =
    authorization.startsWith(`AWS4-HMAC-SHA256 Credential=${ACCESS_KEY_ID}/`) &&
    request.headers["x-amz-date"] !== undefined &&
    request.headers["x-amz-content-sha256"] !== undefined;
  if (!signed) {
    status(response, 403);
    return;
  }
  if (delayMs > 0) await sleep(delayMs);
  if (response.destroyed) return;
  if (failWithStatus !== undefined) {
    status(response, failWithStatus);
    return;
  }
  const pathname = new URL(url, "http://fake-s3").pathname;
  const prefix = `/${BUCKET}/`;
  if (!pathname.startsWith(prefix)) {
    status(response, 404);
    return;
  }
  const key = pathname.slice(prefix.length);
  if (method === "PUT") {
    const body = await readBody(request);
    if (request.headers["if-none-match"] === "*" && objects.has(key)) {
      status(response, 412);
      return;
    }
    objects.set(key, {
      body,
      contentType: request.headers["content-type"],
    });
    status(response, 200);
    return;
  }
  if (method === "GET") {
    const object = objects.get(key);
    if (!object) {
      status(response, 404);
      return;
    }
    response.setHeader("Content-Type", object.contentType ?? "application/octet-stream");
    status(response, 200, object.body);
    return;
  }
  if (method === "DELETE") {
    if (!objects.has(key)) {
      status(response, 404);
      return;
    }
    objects.delete(key);
    status(response, 204);
    return;
  }
  status(response, 405);
}

beforeAll(async () => {
  server = createServer((request, response) => {
    void handle(request, response).catch(() => {
      if (!response.headersSent) status(response, 500);
      else response.end();
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("no server address");
  endpoint = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  objects.clear();
  requests.length = 0;
  failWithStatus = undefined;
  delayMs = 0;
});

function storage(options: { timeoutMs?: number; endpoint?: string } = {}): S3ReceiptStorage {
  return new S3ReceiptStorage({
    endpoint: options.endpoint ?? endpoint,
    region: REGION,
    bucket: BUCKET,
    accessKeyId: ACCESS_KEY_ID,
    secretAccessKey: SECRET_ACCESS_KEY,
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
  });
}

function signatureOf(request: RecordedRequest | undefined): string {
  const authorization = String(request?.headers.authorization ?? "");
  const match = /Signature=([0-9a-f]+)/i.exec(authorization);
  if (match?.[1] === undefined) throw new Error("request was not signed");
  return match[1];
}

function expectSigned(request: RecordedRequest | undefined): void {
  if (!request) throw new Error("no request recorded");
  const authorization = String(request.headers.authorization ?? "");
  expect(authorization.startsWith(`AWS4-HMAC-SHA256 Credential=${ACCESS_KEY_ID}/`)).toBe(true);
  expect(authorization).toContain(`/${REGION}/s3/aws4_request`);
  expect(String(request.headers["x-amz-date"] ?? "")).toMatch(/^\d{8}T\d{6}Z$/);
  expect(request.headers["x-amz-content-sha256"]).toBeDefined();
}

describe("S3ReceiptStorage", () => {
  it("AC-15.3 puts, gets and deletes a photo with signed path-style requests", async () => {
    const store = storage({ endpoint: `${endpoint}/` });
    const photo = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

    await store.put("receipts/photo.jpg", photo);

    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ method: "PUT", url: `/${BUCKET}/receipts/photo.jpg` });
    expectSigned(requests[0]);
    expect(requests[0]?.headers["content-type"]).toBe("image/jpeg");
    expect(requests[0]?.headers["if-none-match"]).toBe("*");
    expect(objects.get("receipts/photo.jpg")?.body).toEqual(photo);

    const read = await store.get("receipts/photo.jpg");

    expect(read).toEqual(photo);
    expect(requests[1]).toMatchObject({ method: "GET", url: `/${BUCKET}/receipts/photo.jpg` });
    expectSigned(requests[1]);

    await store.delete("receipts/photo.jpg");

    expect(objects.has("receipts/photo.jpg")).toBe(false);
    expect(requests[2]).toMatchObject({ method: "DELETE", url: `/${BUCKET}/receipts/photo.jpg` });
    expectSigned(requests[2]);
  });

  it("AC-15.3 rejects a repeated put with 412 without overwriting and accepts a double delete", async () => {
    const store = storage();
    const original = Buffer.from([0xff, 0xd8, 0xff, 1]);
    const replacement = Buffer.from([0xff, 0xd8, 0xff, 2]);

    await store.put("same-key.jpg", original);
    const error = await store.put("same-key.jpg", replacement).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain("412");
    expect((error as Error).message).not.toContain(SECRET_ACCESS_KEY);
    expect(objects.get("same-key.jpg")?.body).toEqual(original);

    await store.delete("same-key.jpg");
    await expect(store.delete("same-key.jpg")).resolves.toBeUndefined();

    expect(objects.has("same-key.jpg")).toBe(false);
    expect(requests.filter((request) => request.method === "DELETE")).toHaveLength(2);
  });

  it("AC-15.4 returns null for a key without a photo", async () => {
    const store = storage();

    await expect(store.get("missing.jpg")).resolves.toBeNull();

    expect(requests[0]).toMatchObject({ method: "GET", url: `/${BUCKET}/missing.jpg` });
    expectSigned(requests[0]);
  });

  it("AC-15.4 turns a 500 into an error without the secret key or the signature", async () => {
    failWithStatus = 500;
    const store = storage();

    for (const operation of [
      () => store.get("any.jpg"),
      () => store.put("any.jpg", Buffer.from([1, 2, 3])),
      () => store.delete("any.jpg"),
    ]) {
      const error = await operation().catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(Error);
      const message = (error as Error).message;
      expect(message).toContain("500");
      expect(message).not.toContain(SECRET_ACCESS_KEY);
      expect(message).not.toContain(signatureOf(requests.at(-1)));
    }
  });

  it("AC-15.4 times out a slow server without the secret key or the signature in the message", async () => {
    delayMs = 500;
    const store = storage({ timeoutMs: 100 });
    const startedAt = Date.now();

    const error = await store.get("slow.jpg").catch((caught: unknown) => caught);
    const elapsed = Date.now() - startedAt;

    expect(error).toBeInstanceOf(Error);
    expect(elapsed).toBeLessThan(2_000);
    const message = (error as Error).message;
    expect(message).not.toContain(SECRET_ACCESS_KEY);
    expect(requests).toHaveLength(1);
    expect(message).not.toContain(signatureOf(requests[0]));
  });
});
