import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Logger } from "@nestjs/common";
import { eq, sql } from "drizzle-orm";
import {
  SMTPServer,
  type SMTPServerAuthentication,
  type SMTPServerDataStream,
  type SMTPServerSession,
} from "smtp-server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PASSWORD_RESET_SUBJECT, passwordResetMail } from "../auth/password-reset.mail.js";
import { DEFAULT_APP_URL } from "../config/env.js";
import { notificationOutbox } from "../db/schema.js";
import { NotificationOutboxService } from "../notifications/notification-outbox.service.js";
import { notificationMail, notificationSubject } from "../notifications/notification-texts.js";
import { createUserWithSession, inject } from "../test/auth-fixtures.js";
import { insertLoad } from "../test/load-fixtures.js";
import { createTestApp, type TestApp } from "../test/test-app.js";
import { Mailer } from "./mailer.js";
import { SmtpMailer } from "./smtp.mailer.js";

/**
 * A throwaway self-signed certificate for the local SMTP server, made per run with openssl, so no
 * private key is ever committed (the repository is public).
 */
function selfSignedCertificate(): { key: Buffer; cert: Buffer } {
  const dir = mkdtempSync(join(tmpdir(), "rastreio-smtp-"));
  try {
    const keyPath = join(dir, "key.pem");
    const certPath = join(dir, "cert.pem");
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "ec",
        "-pkeyopt",
        "ec_paramgen_curve:prime256v1",
        "-nodes",
        "-days",
        "1",
        "-subj",
        "/CN=localhost",
        "-keyout",
        keyPath,
        "-out",
        certPath,
      ],
      { stdio: "ignore" },
    );
    return { key: readFileSync(keyPath), cert: readFileSync(certPath) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const { key: KEY, cert: CERT } = selfSignedCertificate();
const SMTP_USER = "rastreio-smtp-user";
const SMTP_PASSWORD = "rastreio-smtp-password";
const MAIL_FROM = "Rastreio Fácil <no-reply@example.com>";

interface ReceivedMessage {
  envelope: { from: string; to: string[] };
  secure: boolean;
  user: string | undefined;
  from: string;
  to: string;
  subject: string;
  text: string;
}

interface AuthAttempt {
  username: string | undefined;
  secure: boolean;
}

const messages: ReceivedMessage[] = [];
const authAttempts: AuthAttempt[] = [];
let rejectRecipients = false;
let testApp: TestApp;
let smtpServer: SMTPServer;
let hangingServer: SMTPServer;
let smtpPort: number;
let hangingPort: number;

function decodeQuotedPrintable(text: string, underscoresAsSpaces = false): Buffer {
  const bytes: number[] = [];
  const normalized = underscoresAsSpaces ? text.replace(/_/g, " ") : text;
  for (let i = 0; i < normalized.length; i++) {
    const char = normalized.charAt(i);
    if (char === "=") {
      if (normalized.charAt(i + 1) === "\r" && normalized.charAt(i + 2) === "\n") {
        i += 2;
        continue;
      }
      if (normalized.charAt(i + 1) === "\n") {
        i += 1;
        continue;
      }
      const hex = normalized.slice(i + 1, i + 3);
      if (/^[0-9A-Fa-f]{2}$/.test(hex)) {
        bytes.push(Number.parseInt(hex, 16));
        i += 2;
        continue;
      }
    }
    bytes.push(normalized.charCodeAt(i));
  }
  return Buffer.from(bytes);
}

function decodeMimeHeader(value: string): string {
  // Whitespace between two encoded words is not part of the header value (RFC 2047).
  const joined = value.replace(/(=\?[^?]+\?[bBqQ]\?[^?]*\?=)\s+(?==\?)/g, "$1");
  return joined.replace(
    /=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g,
    (_match, charset: string, encoding: string, encoded: string) => {
      const bytes =
        encoding.toLowerCase() === "b"
          ? Buffer.from(encoded, "base64")
          : decodeQuotedPrintable(encoded, true);
      const normalized = charset.toLowerCase();
      const encodingName: BufferEncoding =
        normalized === "utf-8" || normalized === "utf8" ? "utf8" : "latin1";
      return bytes.toString(encodingName);
    },
  );
}

function decodeBody(body: string, encoding: string): string {
  let decoded: string;
  if (encoding === "quoted-printable") decoded = decodeQuotedPrintable(body).toString("utf8");
  else if (encoding === "base64") {
    decoded = Buffer.from(body.replace(/\s+/g, ""), "base64").toString("utf8");
  } else decoded = body;
  return decoded.replace(/\r\n/g, "\n").replace(/\n$/, "");
}

function parseMessage(raw: string): { from: string; to: string; subject: string; text: string } {
  const crlf = raw.indexOf("\r\n\r\n");
  const lf = raw.indexOf("\n\n");
  const splitAt = crlf >= 0 ? crlf : lf;
  const separatorLength = crlf >= 0 ? 4 : 2;
  const headerBlock = splitAt >= 0 ? raw.slice(0, splitAt) : raw;
  const body = splitAt >= 0 ? raw.slice(splitAt + separatorLength) : "";
  const headers = new Map<string, string>();
  let current: string | undefined;
  for (const line of headerBlock.split(/\r?\n/)) {
    if (/^[ \t]/.test(line) && current !== undefined) {
      headers.set(current, `${headers.get(current) ?? ""} ${line.trim()}`);
      continue;
    }
    const colon = line.indexOf(":");
    if (colon === -1) continue;
    current = line.slice(0, colon).trim().toLowerCase();
    headers.set(current, line.slice(colon + 1).trim());
  }
  const encoding = (headers.get("content-transfer-encoding") ?? "7bit").trim().toLowerCase();
  return {
    from: decodeMimeHeader(headers.get("from") ?? ""),
    to: decodeMimeHeader(headers.get("to") ?? ""),
    subject: decodeMimeHeader(headers.get("subject") ?? ""),
    text: decodeBody(body, encoding),
  };
}

function listen(instance: SMTPServer): Promise<number> {
  return new Promise((resolve, reject) => {
    const listener = instance.listen(0, "127.0.0.1", () => {
      const address = listener.address();
      if (address === null || typeof address === "string") {
        reject(new Error("no server address"));
        return;
      }
      resolve(address.port);
    });
    listener.once("error", reject);
  });
}

function closeServer(instance: SMTPServer): Promise<void> {
  return new Promise((resolve) => instance.close(() => resolve()));
}

function authenticate(
  auth: SMTPServerAuthentication,
  session: SMTPServerSession,
  callback: (err: Error | null | undefined, response?: { user?: string }) => void,
): void {
  authAttempts.push({ username: auth.username, secure: session.secure });
  if (auth.username === SMTP_USER && auth.password === SMTP_PASSWORD) {
    callback(null, { user: auth.username });
    return;
  }
  callback(new Error("Authentication failed"));
}

function recordMessage(
  stream: SMTPServerDataStream,
  session: SMTPServerSession,
  callback: (err?: Error | null, message?: string) => void,
): void {
  const chunks: Buffer[] = [];
  stream.on("data", (chunk: Buffer) => chunks.push(chunk));
  stream.on("end", () => {
    const parsed = parseMessage(Buffer.concat(chunks).toString("utf8"));
    messages.push({
      envelope: {
        from: session.envelope.mailFrom === false ? "" : session.envelope.mailFrom.address,
        to: session.envelope.rcptTo.map((rcpt) => rcpt.address),
      },
      secure: session.secure,
      user: typeof session.user === "string" ? session.user : undefined,
      ...parsed,
    });
    callback();
  });
}

beforeAll(async () => {
  smtpServer = new SMTPServer({
    secure: false,
    key: KEY,
    cert: CERT,
    logger: false,
    disableReverseLookup: true,
    closeTimeout: 500,
    onAuth: authenticate,
    onRcptTo(_address, _session, callback) {
      if (!rejectRecipients) {
        callback();
        return;
      }
      const error = new Error("Recipient rejected") as Error & { responseCode?: number };
      error.responseCode = 550;
      callback(error);
    },
    onData: recordMessage,
  });
  smtpPort = await listen(smtpServer);
  hangingServer = new SMTPServer({
    secure: false,
    key: KEY,
    cert: CERT,
    logger: false,
    disableReverseLookup: true,
    closeTimeout: 500,
    onAuth: authenticate,
    onRcptTo(_address, _session, callback) {
      callback();
    },
    // Never answers DATA: the client must fail on its response timeout.
    onData(_stream, _session, _callback) {},
  });
  hangingPort = await listen(hangingServer);
  const mailer = new SmtpMailer({
    host: "127.0.0.1",
    port: smtpPort,
    user: SMTP_USER,
    password: SMTP_PASSWORD,
    from: MAIL_FROM,
    allowSelfSigned: true,
  });
  testApp = await createTestApp({
    env: {
      MAIL_TRANSPORT: "smtp",
      SMTP_HOST: "127.0.0.1",
      SMTP_PORT: smtpPort,
      SMTP_USER,
      SMTP_PASSWORD,
      MAIL_FROM,
    },
    mailer,
  });
});

beforeEach(() => {
  messages.length = 0;
  rejectRecipients = false;
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await testApp.app.close();
  await closeServer(smtpServer);
  await closeServer(hangingServer);
});

const outboxService = () => testApp.app.get(NotificationOutboxService);

const outboxRow = async (id: string) =>
  (await testApp.db.select().from(notificationOutbox).where(eq(notificationOutbox.id, id)))[0];

async function enqueueDriverLinked(userId: string, loadId: string): Promise<string> {
  const [row] = await testApp.db
    .insert(notificationOutbox)
    .values({
      userId,
      kind: "driver_linked",
      loadId,
      dedupeKey: `driver_linked:${loadId}:${userId}:${randomUUID()}`,
    })
    .returning({ id: notificationOutbox.id });
  if (!row) throw new Error("insert returned no row");
  return row.id;
}

async function makeDue(rowId: string): Promise<void> {
  await testApp.db.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    await tx
      .update(notificationOutbox)
      .set({ nextAttemptAt: sql`now() - interval '1 second'` })
      .where(eq(notificationOutbox.id, rowId));
  });
}

function captureLogger(): () => string {
  const spies = (["log", "error", "warn", "debug", "verbose"] as const).map((method) =>
    vi.spyOn(Logger.prototype, method).mockImplementation(() => {}),
  );
  return () => spies.flatMap((spy) => spy.mock.calls.flat().map(String)).join("\n");
}

describe("SmtpMailer (AC-15.1)", () => {
  it("AC-15.1 sends the password reset email over authenticated TLS SMTP", async () => {
    const user = await createUserWithSession(testApp.app, { role: "driver" });

    const response = await inject(testApp.app, {
      method: "POST",
      url: "/auth/password-reset/request",
      payload: { email: user.email },
    });
    expect(response.statusCode).toBe(202);

    await vi.waitFor(() => {
      expect(messages.some((message) => message.envelope.to.includes(user.email))).toBe(true);
    });
    const message = messages.find((candidate) => candidate.envelope.to.includes(user.email));
    if (!message) throw new Error("password reset email did not arrive");
    const link = /http:\/\/localhost:8081\/reset-password#token=[A-Za-z0-9_-]+/.exec(message.text);
    if (!link) throw new Error("password reset email has no link");
    const expected = passwordResetMail(user.email, link[0]);

    expect(message.from).toContain("no-reply@example.com");
    expect(message.from).toContain("Rastreio Fácil");
    expect(message.envelope.from).toBe("no-reply@example.com");
    expect(message.envelope.to).toEqual([user.email]);
    expect(message.to).toContain(user.email);
    expect(message.subject).toBe(PASSWORD_RESET_SUBJECT);
    expect(message.subject).toBe(expected.subject);
    expect(message.text).toBe(expected.text);
    expect(message.secure).toBe(true);
    expect(message.user).toBe(SMTP_USER);
    expect(authAttempts.length).toBeGreaterThan(0);
    expect(authAttempts.every((attempt) => attempt.secure)).toBe(true);
    expect(authAttempts.every((attempt) => attempt.username === SMTP_USER)).toBe(true);
  });

  it("AC-15.1 sends a part 08 notification over authenticated TLS SMTP", async () => {
    const shipper = await createUserWithSession(testApp.app, { role: "shipper" });
    const loadId = await insertLoad(testApp.db, { shipperId: shipper.user.id, status: "paid" });
    const rowId = await enqueueDriverLinked(shipper.user.id, loadId);

    await outboxService().drain();

    const message = messages.find((candidate) => candidate.envelope.to.includes(shipper.email));
    if (!message) throw new Error("notification email did not arrive");
    const expected = notificationMail(
      shipper.email,
      "driver_linked",
      { name: null, pickupAddress: "Rua A, 1", dropoffAddress: "Rua B, 2" },
      DEFAULT_APP_URL,
    );

    expect(message.from).toContain("no-reply@example.com");
    expect(message.from).toContain("Rastreio Fácil");
    expect(message.envelope.from).toBe("no-reply@example.com");
    expect(message.envelope.to).toEqual([shipper.email]);
    expect(message.to).toContain(shipper.email);
    expect(message.subject).toBe(notificationSubject("driver_linked"));
    expect(message.subject).toBe(expected.subject);
    expect(message.text).toBe(expected.text);
    expect(message.secure).toBe(true);
    expect(message.user).toBe(SMTP_USER);
    expect(await outboxRow(rowId)).toMatchObject({ status: "sent", attempts: 0 });
  });
});

describe("SmtpMailer failures (AC-15.2)", () => {
  it("AC-15.2 rejects a refused recipient, retries the part 08 row with backoff and logs no email data", async () => {
    const shipper = await createUserWithSession(testApp.app, { role: "shipper" });
    const loadId = await insertLoad(testApp.db, { shipperId: shipper.user.id, status: "paid" });
    const rowId = await enqueueDriverLinked(shipper.user.id, loadId);
    const expected = notificationMail(
      shipper.email,
      "driver_linked",
      { name: null, pickupAddress: "Rua A, 1", dropoffAddress: "Rua B, 2" },
      DEFAULT_APP_URL,
    );
    rejectRecipients = true;
    const logged = captureLogger();

    await outboxService().drain();

    expect(await outboxRow(rowId)).toMatchObject({
      status: "pending",
      attempts: 1,
      sentAt: null,
    });
    const [wait] = await testApp.db
      .select({
        seconds: sql<number>`extract(epoch from ${notificationOutbox.nextAttemptAt} - now())::int`,
      })
      .from(notificationOutbox)
      .where(eq(notificationOutbox.id, rowId));
    expect(wait?.seconds).toBeGreaterThanOrEqual(60);
    expect(wait?.seconds).toBeLessThanOrEqual(125);
    expect(messages.filter((message) => message.envelope.to.includes(shipper.email))).toHaveLength(
      0,
    );

    for (let attempt = 2; attempt <= 5; attempt++) {
      await makeDue(rowId);
      await outboxService().drain();
      const current = await outboxRow(rowId);
      if (attempt < 5) {
        expect(current).toMatchObject({ status: "pending", attempts: attempt, sentAt: null });
      } else {
        expect(current).toMatchObject({ status: "failed", attempts: 5, sentAt: null });
      }
    }

    const log = logged();
    expect(log).toContain("notification delivery failed");
    expect(log).not.toContain(shipper.email);
    expect(log).not.toContain(expected.subject);
    expect(log).not.toContain(expected.text);
  });

  it("AC-15.2 fails a server that never answers within the short test timeout and logs no email data", async () => {
    const shipper = await createUserWithSession(testApp.app, { role: "shipper" });
    const loadId = await insertLoad(testApp.db, { shipperId: shipper.user.id, status: "paid" });
    const rowId = await enqueueDriverLinked(shipper.user.id, loadId);
    const expected = notificationMail(
      shipper.email,
      "driver_linked",
      { name: null, pickupAddress: "Rua A, 1", dropoffAddress: "Rua B, 2" },
      DEFAULT_APP_URL,
    );
    const hangingMailer = new SmtpMailer({
      host: "127.0.0.1",
      port: hangingPort,
      user: SMTP_USER,
      password: SMTP_PASSWORD,
      from: MAIL_FROM,
      allowSelfSigned: true,
      connectionTimeoutMs: 150,
      responseTimeoutMs: 150,
    });
    const appMailer = testApp.app.get(Mailer);
    if (!(appMailer instanceof SmtpMailer)) throw new Error("the test app must use SmtpMailer");
    vi.spyOn(appMailer, "send").mockImplementation((message) => hangingMailer.send(message));
    const logged = captureLogger();
    const startedAt = Date.now();

    try {
      await outboxService().drain();
    } finally {
      await hangingMailer.close();
    }
    const elapsed = Date.now() - startedAt;

    expect(elapsed).toBeLessThan(3_000);
    expect(await outboxRow(rowId)).toMatchObject({
      status: "pending",
      attempts: 1,
      sentAt: null,
    });
    const [wait] = await testApp.db
      .select({
        seconds: sql<number>`extract(epoch from ${notificationOutbox.nextAttemptAt} - now())::int`,
      })
      .from(notificationOutbox)
      .where(eq(notificationOutbox.id, rowId));
    expect(wait?.seconds).toBeGreaterThanOrEqual(60);
    expect(wait?.seconds).toBeLessThanOrEqual(125);
    const log = logged();
    expect(log).not.toContain(shipper.email);
    expect(log).not.toContain(expected.subject);
    expect(log).not.toContain(expected.text);
  });
});
