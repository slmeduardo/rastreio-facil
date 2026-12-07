import type { AccountDeletionBlockingStatus, AuthUser } from "@rastreio/shared";
import { activeLoadMessage } from "./active-load-message";

const GENERIC_DRIVER = "Você tem uma carga em andamento. Conclua a carga antes de excluir a conta.";

describe("activeLoadMessage (plan 0008, decision 7)", () => {
  it.each<[AuthUser["role"], AccountDeletionBlockingStatus, string]>([
    [
      "shipper",
      "awaiting_payment",
      "Você tem uma carga aguardando pagamento. Se não for paga, ela expira sozinha em até 30 minutos. Depois, tente de novo.",
    ],
    [
      "shipper",
      "paid",
      "Você tem uma carga que ainda não começou a ser rastreada. Cancele a carga para excluir a conta. Os R$ 15 viram crédito, que se perde com a exclusão.",
    ],
    [
      "shipper",
      "linked",
      "Você tem uma carga que ainda não começou a ser rastreada. Cancele a carga para excluir a conta. Os R$ 15 viram crédito, que se perde com a exclusão.",
    ],
    [
      "shipper",
      "tracking",
      "Uma carga sua está em rastreio. Use 'Encerrar carga' quando ela for entregue. Depois, tente de novo.",
    ],
    [
      "driver",
      "linked",
      "Você tem uma carga vinculada. Desista da carga para excluir a conta. Você não recebe o prêmio dela.",
    ],
    [
      "driver",
      "tracking",
      "Você tem uma carga em rastreio. Envie o canhoto para concluir a carga. Sem canhoto, ela termina sozinha em até 96 horas de rastreio, e você não recebe o prêmio. Depois, tente de novo.",
    ],
    ["driver", "awaiting_payment", GENERIC_DRIVER],
    ["driver", "paid", GENERIC_DRIVER],
  ])("%s, %s", (role, status, text) => {
    expect(activeLoadMessage(role, status)).toBe(text);
  });

  // Rule 2.5: what is lost, before acting (rule 6.4: no receipt by the deadline, no reward).
  it.each<AccountDeletionBlockingStatus>(["linked", "tracking"])(
    "the driver's %s line says the reward is lost",
    (status) => {
      expect(activeLoadMessage("driver", status)).toContain("não recebe o prêmio");
    },
  );

  it("the deadlines: 30 minutes of Pix (4.2) and 96 hours of tracking (6.4)", () => {
    expect(activeLoadMessage("shipper", "awaiting_payment")).toContain("30 minutos");
    expect(activeLoadMessage("driver", "tracking")).toContain("96 horas");
  });
});
