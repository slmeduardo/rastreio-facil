import type { ApiErrorCode } from "@rastreio/shared";
import type { ClientError } from "./client";
import { formatCountdown, formatRetryAfter } from "./retry-after";

/** Per-screen texts that replace the defaults; may contain "{wait}" (see `messageForError`). */
export type MessageOverrides = Partial<Record<ApiErrorCode, string>>;

const SOMETHING_WRONG = "Algo deu errado do nosso lado. Tente de novo.";

/**
 * `400 invalid_token`, owned here so `api/` imports nothing of `links/` (plan 0017: `links → api`);
 * the link screens read it as `LINK_INVALID_MESSAGE`.
 */
export const INVALID_TOKEN_MESSAGE =
  "Este link não vale mais: já foi usado, venceu ou veio incompleto. Peça um novo.";

/**
 * The pt-BR text of an error (plan 0009, decision 5). Never includes what the user typed nor data
 * from the server, and never logs (rules 2.6 and 13). "{wait}" becomes the `Retry-After` wait
 * ("em 12 minutos").
 */
export function messageForError(error: ClientError, overrides?: MessageOverrides): string {
  switch (error.kind) {
    case "network":
      return "Não foi possível falar com o servidor. Confira a internet e tente de novo.";
    case "unexpected":
      return SOMETHING_WRONG;
    case "api": {
      const { code } = error.error;
      const text = overrides?.[code] ?? defaultMessage(code);
      return text.replaceAll("{wait}", formatRetryAfter(error.retryAfterSeconds));
    }
    default: {
      const _exhaustive: never = error;
      return _exhaustive;
    }
  }
}

/** The existing default text of an API error code, for a code kept on the device to show later. */
export function messageForApiCode(code: ApiErrorCode): string {
  return defaultMessage(code);
}

/** Title of the login notice while a `429` keeps the password and the button off. */
export const TOO_MANY_ATTEMPTS_TITLE = "Muitas tentativas";

/** Title of the deletion notice when an active load blocks it (`409 active_load`). */
export const ACTIVE_LOAD_TITLE = "Carga em andamento";

/**
 * Body of that notice, with the time left as `m:ss`. A screen never writes this text itself.
 */
export function tooManyAttemptsCountdown(seconds: number): string {
  return `Espere ${formatCountdown(seconds)} para tentar de novo, ou troque a senha.`;
}

/** The sentence announced once when the `429` arrives, not on every tick of the countdown. */
export function tooManyAttemptsAnnouncement(seconds: number): string {
  return `${TOO_MANY_ATTEMPTS_TITLE}. ${tooManyAttemptsCountdown(seconds)}`;
}

/** A failed authenticated action of a screen (plan 0015, `401` contract, item 1). */
export const SIGNED_IN_ACTION_FAILED = "Não foi possível concluir. Tente de novo.";

/**
 * `429 too_many_attempts` of the account export (5 per hour; plan 0010, AC-10.5): the login's
 * generic wait would invite a retry before the hour; this screen says when to come back.
 */
export const ACCOUNT_EXPORT_LIMIT_MESSAGE =
  "Você já baixou seus dados várias vezes. Tente de novo em uma hora.";

/**
 * The text of a failed authenticated action of a screen (plan 0017): `messageForError` with the
 * `unauthorized` always neutral, applied last. The session store decides the session (it adopts a
 * newer one or ends it, and the guard shows "Sua sessão terminou"), so the screen never says it
 * ended. The type keeps a screen from replacing that text.
 */
export function messageForSignedInAction(
  error: ClientError,
  overrides?: Omit<MessageOverrides, "unauthorized">,
): string {
  return messageForError(error, { ...overrides, unauthorized: SIGNED_IN_ACTION_FAILED });
}

/** Exhaustive: a code added to the shared package breaks the typecheck until it gets a text. */
function defaultMessage(code: ApiErrorCode): string {
  switch (code) {
    case "invalid_body":
      return "Confira os campos destacados.";
    case "email_taken":
      return "Este e-mail já tem uma conta.";
    case "terms_outdated":
      return "Os termos de uso mudaram. Atualize o app (ou recarregue a página) para ver a versão nova.";
    case "invalid_credentials":
      return "E-mail ou senha incorretos.";
    case "unauthorized":
      return "Sua sessão terminou. Entre de novo.";
    case "forbidden":
      return "Esta ação não está disponível para o seu tipo de conta.";
    case "admin_forbidden":
      return "Seu papel não permite esta ação.";
    case "already_banned":
      return "Esta conta já está bloqueada.";
    case "account_unavailable":
      return "Conta excluída ou bloqueada.";
    case "too_many_attempts":
      return "Muitas tentativas. Tente de novo {wait}.";
    case "invalid_token":
      return INVALID_TOKEN_MESSAGE; // one source with the link screens
    case "service_unavailable":
      return "O serviço está ocupado. Tente de novo em alguns segundos.";
    case "active_load":
      return "Você tem uma carga em andamento.";
    case "pix_unavailable":
      return "Não foi possível gerar o Pix agora. Tente de novo em alguns instantes.";
    case "quote_changed":
      return "O valor mudou. Confira o novo total antes de continuar.";
    case "too_many_pending_loads":
      return "Você já tem cargas aguardando pagamento. Pague ou espere o Pix vencer.";
    case "invalid_code":
      return "Código inválido, já usado ou vencido. Confira com quem enviou.";
    case "driver_has_active_load":
      return "Você já tem uma carga em andamento.";
    case "load_not_cancellable":
      return "Esta carga não pode mais ser cancelada. Se precisar, fale com o suporte.";
    case "swap_not_allowed":
      return "Não é mais possível trocar o motorista desta carga.";
    case "addresses_locked":
      return "O rastreio já começou: os endereços estão travados.";
    case "address_edits_exhausted":
      return "As correções acabaram.";
    case "balance_not_acknowledged":
      return "Você tem crédito, que se perde com a exclusão da conta.";
    case "wallet_balance":
      return "Saque o saldo da carteira antes de excluir a conta.";
    case "closing_amount_mismatch":
      return "O saldo mudou. Atualize a carteira e tente de novo.";
    case "consent_outdated":
      return "O termo de localização mudou. Atualize o app para ver a versão nova.";
    case "receipt_too_far":
      return "A foto precisa ser tirada a até 2 km do destino.";
    case "invalid_receipt":
      return "A foto não foi aceita. Tire outra.";
    case "not_tracking":
      return "A viagem desta carga já terminou ou ainda não começou.";
    case "receipt_expired":
      return "A foto foi apagada 90 dias depois do fim da carga, como dizem os termos.";
    case "load_not_closable":
      return "Esta carga só pode ser encerrada durante o rastreio.";
    case "email_not_verified":
      return "Confirme o seu e-mail em Minha conta antes de sacar.";
    case "pix_key_required":
      return "Cadastre o CPF e a chave Pix antes de sacar.";
    case "withdrawal_blocked":
      return "O saque está bloqueado por um tempo depois da troca de senha ou de chave Pix.";
    case "withdrawals_paused":
      return "Saques pausados para conferência. Seu saldo está seguro. Tente mais tarde.";
    case "account_banned":
      return "Este acesso está bloqueado. Se acha que é um engano, fale com o suporte.";
    case "cpf_banned":
      return "Este CPF não pode receber saques. Fale com o suporte.";
    case "insufficient_balance":
      return "Saldo disponível insuficiente.";
    case "withdrawal_pending":
      return "Há um saque em processamento. Espere ele terminar.";
    case "cpf_in_use":
      return "Este CPF já está em outra conta. Fale com o suporte.";
    case "cpf_locked":
      return "O CPF da conta não pode ser trocado.";
    case "cpf_has_withdrawals":
      return "Esta conta já teve saque pago ou em andamento: o CPF não pode ser liberado.";
    case "money_request_not_pending":
      return "Este pedido já foi decidido.";
    case "money_request_self_approval":
      return "Quem pediu não pode aprovar o próprio pedido.";
    case "money_request_too_early":
      return "Ainda não pode executar: espere o horário indicado.";
    case "money_request_invalid_target":
      return "O caso mudou e esta ação não vale mais. Atualize a página.";
    case "money_request_duplicate":
      return "Já existe um pedido aguardando para este caso.";
    case "provider_unavailable":
      return "O provedor do Pix não respondeu. Tente de novo em alguns minutos.";
    case "not_found":
    case "payload_too_large":
    case "bad_request":
    case "internal_error":
      return SOMETHING_WRONG;
    default: {
      const _exhaustive: never = code;
      return _exhaustive;
    }
  }
}
