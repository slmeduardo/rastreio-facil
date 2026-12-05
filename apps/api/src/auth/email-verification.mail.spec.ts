import { describe, expect, it } from "vitest";
import { EMAIL_TOKEN_TTL_MINUTES } from "./auth.constants.js";
import { EMAIL_VERIFICATION_SUBJECT, emailVerificationMail } from "./email-verification.mail.js";

const TO = "driver@example.com";
const LINK = `http://localhost:8081/verify-email#token=${"t".repeat(43)}`;

describe("emailVerificationMail", () => {
  it("says the role, the signup date, the deadline and 'não confirme'", () => {
    const mail = emailVerificationMail(TO, LINK, {
      role: "driver",
      createdAt: new Date("2026-03-15T12:00:00Z"),
    });

    expect(mail.to).toBe(TO);
    expect(mail.subject).toBe(EMAIL_VERIFICATION_SUBJECT);
    expect(mail.subject).toBe("Confirme seu e-mail no Rastreio Fácil");
    expect(mail.text).toContain(
      "Uma conta de motorista foi criada no Rastreio Fácil com este e-mail em 15/03/2026.",
    );
    expect(mail.text).toContain(`em até ${EMAIL_TOKEN_TTL_MINUTES.email_verification / 60} horas`);
    expect(mail.text).toContain("48 horas");
    expect(mail.text).toContain(`\n${LINK}\n`);
    expect(mail.text).toContain("Se não foi você, não confirme");
  });

  it("uses the São Paulo date: a signup at 01:00 UTC shows the day before", () => {
    const mail = emailVerificationMail(TO, LINK, {
      role: "driver",
      createdAt: new Date("2026-03-15T01:00:00Z"),
    });

    expect(mail.text).toContain("com este e-mail em 14/03/2026.");
  });

  it("names the shipper role", () => {
    const mail = emailVerificationMail(TO, LINK, {
      role: "shipper",
      createdAt: new Date("2026-03-15T12:00:00Z"),
    });

    expect(mail.text).toContain("Uma conta de embarcador foi criada");
  });

  it("carries no personal data besides the link, the role and the date", () => {
    const mail = emailVerificationMail(TO, LINK, {
      role: "driver",
      createdAt: new Date("2026-03-15T12:00:00Z"),
    });

    expect(mail.text).not.toContain(TO);
    expect(mail.text).not.toContain("driver@");
  });
});
