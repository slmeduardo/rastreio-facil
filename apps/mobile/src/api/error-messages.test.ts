import { API_ERROR_CODES, type ApiError, type ApiErrorCode } from "@rastreio/shared";
import type { ClientError } from "./client";
import {
  INVALID_TOKEN_MESSAGE,
  messageForError,
  messageForSignedInAction,
  SIGNED_IN_ACTION_FAILED,
} from "./error-messages";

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
        : code === "balance_not_acknowledged"
          ? { code, balanceCents: 1500 }
          : code === "wallet_balance"
            ? { code, availableCents: 300, pendingCents: 0, releasesAt: null }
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
    // One source: the literal is checked with the link texts (link-messages.test.ts).
    ["invalid_token", INVALID_TOKEN_MESSAGE],
    ["service_unavailable", "O serviço está ocupado. Tente de novo em alguns segundos."],
    [
      "withdrawals_paused",
      "Saques pausados para conferência. Seu saldo está seguro. Tente mais tarde.",
    ],
    ["active_load", "Você tem uma carga em andamento."],
    ["not_found", SOMETHING_WRONG],
    ["payload_too_large", SOMETHING_WRONG],
    ["bad_request", SOMETHING_WRONG],
    ["internal_error", SOMETHING_WRONG],
    ["already_banned", "Esta conta já está bloqueada."],
    ["account_unavailable", "Conta excluída ou bloqueada."],
    ["wallet_balance", "Saque o saldo da carteira antes de excluir a conta."],
    ["closing_amount_mismatch", "O saldo mudou. Atualize a carteira e tente de novo."],
    ["money_request_not_pending", "Este pedido já foi decidido."],
    ["money_request_self_approval", "Quem pediu não pode aprovar o próprio pedido."],
    ["money_request_too_early", "Ainda não pode executar: espere o horário indicado."],
    ["money_request_invalid_target", "O caso mudou e esta ação não vale mais. Atualize a página."],
    ["money_request_duplicate", "Já existe um pedido aguardando para este caso."],
    ["provider_unavailable", "O provedor do Pix não respondeu. Tente de novo em alguns minutos."],
  ])("%s → %p", (code, expected) => {
    expect(messageForError(apiError(code))).toBe(expected);
  });

  it("AC-09.7 maps the new ban texts and the paused withdrawal text", () => {
    expect(messageForError(apiError("account_banned", null, 403))).toBe(
      "Este acesso está bloqueado. Se acha que é um engano, fale com o suporte.",
    );
    expect(messageForError(apiError("cpf_banned", null, 409))).toBe(
      "Este CPF não pode receber saques. Fale com o suporte.",
    );
    expect(messageForError(apiError("withdrawals_paused", null, 503))).toBe(
      "Saques pausados para conferência. Seu saldo está seguro. Tente mais tarde.",
    );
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

describe("messageForSignedInAction (plan 0017)", () => {
  it("unauthorized → the neutral text, never the session end", () => {
    expect(SIGNED_IN_ACTION_FAILED).toBe("Não foi possível concluir. Tente de novo.");
    expect(messageForSignedInAction(apiError("unauthorized", null, 401))).toBe(
      SIGNED_IN_ACTION_FAILED,
    );
  });

  it("an override of forbidden changes forbidden; unauthorized stays neutral", () => {
    const overrides = { forbidden: "Senha incorreta." };
    expect(messageForSignedInAction(apiError("forbidden", null, 403), overrides)).toBe(
      "Senha incorreta.",
    );
    expect(messageForSignedInAction(apiError("unauthorized", null, 401), overrides)).toBe(
      SIGNED_IN_ACTION_FAILED,
    );
  });

  it.each(API_ERROR_CODES.filter((code) => code !== "unauthorized"))(
    "%s → the default text",
    (code) => {
      expect(messageForSignedInAction(apiError(code, 720, 429))).toBe(
        messageForError(apiError(code, 720, 429)),
      );
    },
  );

  it("network and unexpected → the default texts", () => {
    expect(messageForSignedInAction({ kind: "network" })).toBe(
      messageForError({ kind: "network" }),
    );
    expect(messageForSignedInAction({ kind: "unexpected", status: 502 })).toBe(SOMETHING_WRONG);
  });
});
