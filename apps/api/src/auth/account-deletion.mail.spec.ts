import { describe, expect, it } from "vitest";
import {
  ACCOUNT_DELETION_SUBJECT,
  accountDeletionMail,
  SUPPORT_FALLBACK,
} from "./account-deletion.mail.js";

const TO = "driver@example.com";
const SUPPORT = "suporte@example.com";
const DELETED_AT = new Date("2026-12-05T15:42:17Z");

describe("accountDeletionMail", () => {
  it("says the date, that it cannot be undone, that the email is free, and quotes SUPPORT_EMAIL", () => {
    const mail = accountDeletionMail(TO, DELETED_AT, SUPPORT);

    expect(mail.to).toBe(TO);
    expect(mail.subject).toBe(ACCOUNT_DELETION_SUBJECT);
    expect(mail.subject).toBe("Sua conta no Rastreio Fácil foi excluída");
    expect(mail.text).toBe(
      [
        "Sua conta no Rastreio Fácil foi excluída em 05/12/2026. Não é possível reativá-la. Você pode criar uma conta nova com este e-mail quando quiser.",
        "",
        "Se não foi você: troque a senha do seu e-mail e nos avise em suporte@example.com.",
      ].join("\n"),
    );
  });

  it("uses the São Paulo date: a deletion at 01:00 UTC shows the day before", () => {
    const mail = accountDeletionMail(TO, new Date("2026-12-05T01:00:00Z"), SUPPORT);

    expect(mail.text).toContain("foi excluída em 04/12/2026.");
  });

  it("has only the date: no time, no role, no link, no token", () => {
    const { text } = accountDeletionMail(TO, DELETED_AT, SUPPORT);

    expect(text).not.toMatch(/\d{1,2}:\d{2}/);
    expect(text).not.toMatch(/motorista|embarcador/i);
    expect(text).not.toContain("http");
    expect(text).not.toContain("#token=");
    expect(text).not.toMatch(/[A-Za-z0-9_-]{43}/);
    expect(text).not.toMatch(/responda/i);
  });

  it("points to the address in the terms of use without SUPPORT_EMAIL", () => {
    const { text } = accountDeletionMail(TO, DELETED_AT, undefined);

    expect(SUPPORT_FALLBACK).toBe(
      "nos avise pelo endereço de suporte publicado nos termos de uso.",
    );
    expect(text.split("\n").at(-1)).toBe(
      `Se não foi você: troque a senha do seu e-mail e ${SUPPORT_FALLBACK}`,
    );
    expect(text).not.toContain("@");
  });
});
