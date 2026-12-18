import type { AccountDeletionBlockingStatus, AuthUser } from "@rastreio/shared";
import { activeLoadMessage } from "./active-load-message";

const GENERIC_DRIVER = "Você tem uma carga em andamento. Conclua a carga antes de excluir a conta.";

const CASES: readonly [AuthUser["role"], AccountDeletionBlockingStatus, string][] = [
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
    "Você tem uma carga em rastreio. Envie o canhoto para concluir a carga. Depois, tente de novo.",
  ],
  ["driver", "awaiting_payment", GENERIC_DRIVER],
  ["driver", "paid", GENERIC_DRIVER],
];

describe("activeLoadMessage (plan 0008, decision 7)", () => {
  it.each(CASES)("%s, %s", (role, status, text) => {
    expect(activeLoadMessage(role, status)).toBe(text);
  });

  // Rule 2.5: what is lost, before acting.
  it("the driver's linked line says the reward is lost", () => {
    expect(activeLoadMessage("driver", "linked")).toContain("não recebe o prêmio");
  });

  it("the Pix deadline stays 30 minutes (4.2)", () => {
    expect(activeLoadMessage("shipper", "awaiting_payment")).toContain("30 minutos");
  });

  // Decision of part 03: no mention of the automatic 96-hour tracking deadline.
  it.each(CASES)("%s, %s does not mention hours or the 96-hour deadline", (role, status) => {
    const text = activeLoadMessage(role, status);
    expect(text).not.toMatch(/horas/i);
    expect(text).not.toContain("96");
  });
});
