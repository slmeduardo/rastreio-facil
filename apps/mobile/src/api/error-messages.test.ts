import { API_ERROR_CODES, type ApiError, type ApiErrorCode } from "@rastreio/shared";
import { LINK_INVALID_MESSAGE } from "@/links/link-messages";
import type { ClientError } from "./client";
import { messageForError } from "./error-messages";

function apiError(
  code: ApiErrorCode,
  retryAfterSeconds: number | null = null,
  status = 400,
): ClientError {
  const error: ApiError =
    code === "invalid_body"
      ? { code, fields: [] }
      : code === "active_load"
        ? { code, loadStatus: "tracking" }
        : { code };
  return { kind: "api", status, error, retryAfterSeconds };
}

const SOMETHING_WRONG = "Algo deu errado do nosso lado. Tente de novo.";

describe("messageForError", () => {
  it.each(API_ERROR_CODES)("has a text for %s", (code) => {
    const text = messageForError(apiError(code));
    expect(text.trim()).not.toBe("");
    expect(text).not.toContain("{wait}");
  });

  it.each<[ApiErrorCode, string]>([
    ["invalid_body", "Confira os campos destacados."],
    ["email_taken", "Este e-mail já tem uma conta."],
    [
      "terms_outdated",
      "Os termos de uso mudaram. Atualize o app (ou recarregue a página) para ver a versão nova.",
    ],
    ["invalid_credentials", "E-mail ou senha incorretos."],
    ["unauthorized", "Sua sessão terminou. Entre de novo."],
    ["forbidden", "Esta ação não está disponível para o seu tipo de conta."],
    // One source: the literal is checked where it lives (link-messages.test.ts).
    ["invalid_token", LINK_INVALID_MESSAGE],
    ["service_unavailable", "O serviço está ocupado. Tente de novo em alguns segundos."],
    ["active_load", "Você tem uma carga em andamento."],
    ["not_found", SOMETHING_WRONG],
    ["payload_too_large", SOMETHING_WRONG],
    ["bad_request", SOMETHING_WRONG],
    ["internal_error", SOMETHING_WRONG],
  ])("%s → %p", (code, expected) => {
    expect(messageForError(apiError(code))).toBe(expected);
  });

  it("network and unexpected", () => {
    expect(messageForError({ kind: "network" })).toBe(
      "Não foi possível falar com o servidor. Confira a internet e tente de novo.",
    );
    expect(messageForError({ kind: "unexpected", status: 502 })).toBe(SOMETHING_WRONG);
  });

  it("429 with 720 s → the wait in minutes", () => {
    expect(messageForError(apiError("too_many_attempts", 720, 429))).toBe(
      "Muitas tentativas. Tente de novo em 12 minutos.",
    );
  });

  it("429 without Retry-After → daqui a pouco", () => {
    expect(messageForError(apiError("too_many_attempts", null, 429))).toBe(
      "Muitas tentativas. Tente de novo daqui a pouco.",
    );
  });

  it("an override replaces the default and may use {wait}", () => {
    const overrides = {
      too_many_attempts:
        "Link inválido ou muitas tentativas. Tente de novo {wait} ou peça um link novo.",
      invalid_credentials: "Senha incorreta.",
    };
    expect(messageForError(apiError("too_many_attempts", 3600, 429), overrides)).toBe(
      "Link inválido ou muitas tentativas. Tente de novo em 1 hora ou peça um link novo.",
    );
    expect(messageForError(apiError("invalid_credentials", null, 401), overrides)).toBe(
      "Senha incorreta.",
    );
    expect(messageForError(apiError("forbidden", null, 403), overrides)).toBe(
      "Esta ação não está disponível para o seu tipo de conta.",
    );
  });
});
