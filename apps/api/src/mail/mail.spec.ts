import { Logger } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { buildAppLink } from "./app-link.js";
import { ConsoleMailer, maskEmail } from "./console.mailer.js";
import { createMailer } from "./mail.module.js";
import type { MailMessage } from "./mailer.js";
import { MemoryMailer } from "./memory.mailer.js";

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
    expect(String(warn.mock.calls[0]?.[0])).toContain("password reset links are written");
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

    expect(createMailer("console")).toBeInstanceOf(ConsoleMailer);
  });

  it("creates a MemoryMailer for memory", () => {
    expect(createMailer("memory")).toBeInstanceOf(MemoryMailer);
  });
});
