import { type AccountDeletionBlockingStatus, type AuthUser, RULES } from "@rastreio/shared";

/**
 * Rule 6.4: a load without a delivery receipt nor the shipper's confirmation closes on its own after
 * this much tracking (`[A CONFIRMAR]`, "padrão: 96 h"). Local until plan 0029 (closing) moves it to
 * the shared package for the API; then this imports it.
 */
const RECEIPT_DEADLINE_HOURS = 96;

/**
 * Why a `409 active_load` blocks the deletion, by role and `loadStatus` (plan 0008, decision 7;
 * rules 4.2, 4.3, 5.5, 5.6 and 6.4): the action in the app that unblocks it, and the deadline when
 * waiting does. Exhaustive in both: a new role or blocking status breaks the typecheck until it
 * gets a text. Plans 0024 to 0029 add the button of each action.
 */
export function activeLoadMessage(
  role: AuthUser["role"],
  status: AccountDeletionBlockingStatus,
): string {
  switch (role) {
    case "shipper":
      return shipperMessage(status);
    case "driver":
      return driverMessage(status);
    default: {
      const _exhaustive: never = role;
      return _exhaustive;
    }
  }
}

function shipperMessage(status: AccountDeletionBlockingStatus): string {
  switch (status) {
    case "awaiting_payment":
      // Rule 4.2: an unpaid Pix expires on its own.
      return `Você tem uma carga aguardando pagamento. Se não for paga, ela expira sozinha em até ${RULES.PIX_VALID_MINUTES} minutos. Depois, tente de novo.`;
    case "paid":
    case "linked":
      // Rules 5.5 and 4.3; the credit is lost on deletion (`[A CONFIRMAR]`, rule 3; checked by 0025).
      return "Você tem uma carga que ainda não começou a ser rastreada. Cancele a carga para excluir a conta. Os R$ 15 viram crédito, que se perde com a exclusão.";
    case "tracking":
      return "Uma carga sua está em rastreio. Use 'Encerrar carga' quando ela for entregue. Depois, tente de novo.";
    default: {
      const _exhaustive: never = status;
      return _exhaustive;
    }
  }
}

function driverMessage(status: AccountDeletionBlockingStatus): string {
  switch (status) {
    case "linked":
      // Rule 5.6: giving up loses the reward.
      return "Você tem uma carga vinculada. Desista da carga para excluir a conta. Você não recebe o prêmio dela.";
    case "tracking":
      // Rule 6.4: without a receipt the load closes on its own and the driver gets nothing.
      return `Você tem uma carga em rastreio. Envie o canhoto para concluir a carga. Sem canhoto, ela termina sozinha em até ${RECEIPT_DEADLINE_HOURS} horas de rastreio, e você não recebe o prêmio. Depois, tente de novo.`;
    case "awaiting_payment":
    case "paid":
      // The API never sends these for a driver (only `linked` and `tracking` block one).
      return "Você tem uma carga em andamento. Conclua a carga antes de excluir a conta.";
    default: {
      const _exhaustive: never = status;
      return _exhaustive;
    }
  }
}
