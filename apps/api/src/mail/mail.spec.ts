import { Logger } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { buildAppLink } from "./app-link.js";
import { ConsoleMailer, maskEmail } from "./console.mailer.js";
import { createMailer } from "./mail.module.js";
import { Mailer, type MailMessage } from "./mailer.js";
import { MemoryMailer } from "./memory.mailer.js";
import { sendInBackground } from "./send-in-background.js";
import { SmtpMailer } from "./smtp.mailer.js";

const TOKEN = "t".repeat(43);
const LINK = `http://localhost:8081/reset-password#token=${TOKEN}`;
const MESSAGE: MailMessage = {
  to: "driver@example.com",
  subject: "Redefinir sua senha do Rastreio Fácil",
  text: `Abra o link: ${LINK}`,
};

describe("maskEmail", () => {
  it("keeps the first letter and the domain", () => {
    expect(maskEmail("driver@example.com")).toBe("d***@example.com");
  });

  it("masks a value without a local part entirely", () => {
    expect(maskEmail("@example.com")).toBe("***");
  });

  it.each(["a@x.com", "ab@x.com"])(
    "hides a local part of up to 2 characters entirely: %s",
    (email) => {
      expect(maskEmail(email)).toBe("***@x.com");
    },
  );

  it("keeps the first letter of a local part of 3 characters", () => {
    expect(maskEmail("abc@x.com")).toBe("a***@x.com");
  });
});

describe("ConsoleMailer", () => {
  let warn: MockInstance;
  let log: MockInstance;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, "warn").mockImplementation(() => {});
    log = vi.spyOn(Logger.prototype, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("warns once, when created, that links go to the log", () => {
    new ConsoleMailer();

    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0]?.[0])).toContain("links with tokens are written");
  });

  it("logs the email once, with the link and without the full recipient", async () => {
    const mailer = new ConsoleMailer();

    await mailer.send(MESSAGE);

    expect(log).toHaveBeenCalledOnce();
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).toContain(LINK);
    expect(logged).toContain("d***@example.com");
    expect(logged).not.toContain(MESSAGE.to);
  });
});

describe("buildAppLink", () => {
  it("puts the token in the fragment of the path", () => {
    expect(buildAppLink("http://localhost:8081", "/reset-password", TOKEN)).toBe(LINK);
  });
});

describe("MemoryMailer", () => {
  it("records the message before the returned promise settles", () => {
    const mailer = new MemoryMailer();

    void mailer.send(MESSAGE);

    expect(mailer.sent).toEqual([MESSAGE]);
    expect(mailer.sentTo(MESSAGE.to)).toEqual([MESSAGE]);
    expect(mailer.sentTo("other@example.com")).toEqual([]);
  });
});

describe("createMailer", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("creates a ConsoleMailer for console", () => {
    vi.spyOn(Logger.prototype, "warn").mockImplementation(() => {});

    expect(createMailer({ MAIL_TRANSPORT: "console" })).toBeInstanceOf(ConsoleMailer);
  });

  it("creates a MemoryMailer for memory", () => {
    expect(createMailer({ MAIL_TRANSPORT: "memory" })).toBeInstanceOf(MemoryMailer);
  });

  it("creates an SmtpMailer for smtp with the configured values", async () => {
    const mailer = createMailer({
      MAIL_TRANSPORT: "smtp",
      SMTP_HOST: "smtp.example.com",
      SMTP_PORT: 587,
      SMTP_USER: "user",
      SMTP_PASSWORD: "password",
      MAIL_FROM: "Rastreio Fácil <no-reply@example.com>",
    });

    expect(mailer).toBeInstanceOf(SmtpMailer);
    await expect(mailer.close()).resolves.toBeUndefined();
  });

  it("AC-15.1 closes the SMTP pool on application shutdown, not before", async () => {
    const mailer = new SmtpMailer({
      host: "smtp.example.com",
      port: 587,
      user: "user",
      password: "password",
      from: "Rastreio Fácil <no-reply@example.com>",
    });

    expect("beforeApplicationShutdown" in mailer).toBe(false);
    await expect(mailer.onApplicationShutdown()).resolves.toBeUndefined();
  });

  it("refuses smtp without one of its required variables", () => {
    expect(() =>
      createMailer({
        MAIL_TRANSPORT: "smtp",
        SMTP_HOST: "smtp.example.com",
        SMTP_USER: "user",
        SMTP_PASSWORD: "password",
      }),
    ).toThrow("MAIL_FROM is required when MAIL_TRANSPORT=smtp");
  });
});

describe("sendInBackground", () => {
  class FailingMailer extends Mailer {
    constructor(private readonly fail: () => Promise<void>) {
      super();
    }

    send(): Promise<void> {
      return this.fail();
    }
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ["a rejection", () => Promise.reject(new Error(`smtp refused for ${MESSAGE.to}`))],
    [
      "a synchronous throw",
      (): Promise<void> => {
        throw new Error(`smtp refused for ${MESSAGE.to}`);
      },
    ],
  ])("turns %s into one error log with the context and without the email", async (_label, fail) => {
    const logger = new Logger("SendInBackgroundSpec");
    const error = vi.spyOn(logger, "error").mockImplementation(() => {});

    expect(() =>
      sendInBackground(new FailingMailer(fail), MESSAGE, logger, "test mail failed"),
    ).not.toThrow();

    await vi.waitFor(() => expect(error).toHaveBeenCalledOnce());
    const logged = error.mock.calls.flat().map(String).join("\n");
    expect(logged).toContain("test mail failed");
    expect(logged).not.toContain(MESSAGE.to);
    expect(logged).not.toContain(TOKEN);
  });

  it("sends the message and logs nothing on success", async () => {
    const mailer = new MemoryMailer();
    const logger = new Logger("SendInBackgroundSpec");
    const error = vi.spyOn(logger, "error").mockImplementation(() => {});

    sendInBackground(mailer, MESSAGE, logger, "test mail failed");

    await vi.waitFor(() => expect(mailer.sent).toEqual([MESSAGE]));
    expect(error).not.toHaveBeenCalled();
  });
});
