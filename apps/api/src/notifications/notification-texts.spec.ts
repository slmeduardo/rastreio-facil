import { describe, expect, it } from "vitest";
import { DEFAULT_APP_URL } from "../config/env.js";
import type { NotificationKind } from "../db/schema.js";
import {
  cityOf,
  notificationLoadLabel,
  notificationMail,
  notificationSubject,
  notificationText,
} from "./notification-texts.js";

const ADDRESSES = {
  name: null,
  pickupAddress: "Rua das Flores, 100 - São Paulo, SP",
  dropoffAddress: "Avenida do Porto, 200 - Curitiba, PR",
};

const SUBJECTS: Record<NotificationKind, string> = {
  driver_linked: "Um motorista pegou a sua carga",
  tracking_started: "O rastreio da sua carga começou",
  load_completed: "Sua carga chegou",
  reward_pending: "Carga concluída: R$ 7,00 a caminho",
  load_unproven: "Sua carga foi encerrada sem comprovação",
  load_cancelled: "A carga foi cancelada pelo embarcador",
  address_edited: "O embarcador corrigiu um endereço",
  driver_released: "Você foi liberado da carga",
  reward_available: "Seus R$ 7,00 já podem ser sacados",
  reward_held: "Prêmio em análise",
  reward_released: "Prêmio liberado",
  reward_forfeited: "Prêmio retido",
};

const KINDS = Object.keys(SUBJECTS) as NotificationKind[];

describe("notification texts (part 08)", () => {
  it("derives the city the same way the app does", () => {
    expect(cityOf("Rua das Flores, 100 - São Paulo, SP")).toBe("São Paulo");
    expect(cityOf("Porto de Santos - Santos, SP")).toBe("Santos");
    expect(cityOf("Rua XV de Novembro, 500 - Centro - Curitiba, PR")).toBe("Curitiba");
  });

  it("refuses addresses without a city separator or that carry coordinates", () => {
    expect(cityOf("Rua sem cidade")).toBeNull();
    expect(cityOf("Ponto no mapa (-10.12345, -50.54321)")).toBeNull();
    expect(cityOf("Ponto no mapa (-23.55, -46.63) - São Paulo, SP")).toBeNull();
    expect(cityOf("Ponto no mapa")).toBeNull();
    expect(cityOf("Rua das Flores, 100 - ")).toBeNull();
  });

  it("uses the quoted load name, or 'Carga de {cidade} para {cidade}'", () => {
    expect(notificationLoadLabel(ADDRESSES)).toBe("Carga de São Paulo para Curitiba");
    expect(notificationLoadLabel({ ...ADDRESSES, name: "Mudança da Ana" })).toBe(
      "Carga “Mudança da Ana”",
    );
    expect(notificationLoadLabel({ ...ADDRESSES, name: "   " })).toBe(
      "Carga de São Paulo para Curitiba",
    );
  });

  it("sanitizes load names: controls and line breaks to spaces, collapsed and trimmed", () => {
    const label = notificationLoadLabel({
      ...ADDRESSES,
      name: "  NF\u0007\t4821\nsegunda\u2028linha  ",
    });

    expect(label).toBe("Carga “NF 4821 segunda linha”");
    expect(label).not.toMatch(/[\p{Cc}\p{Zl}\p{Zp}]/u);
  });

  it("falls back to 'Sua carga' when either city is unavailable", () => {
    const mapPoint = {
      name: null,
      pickupAddress: "Ponto no mapa (-23.55000, -46.63000)",
      dropoffAddress: "Avenida do Porto, 200 - Curitiba, PR",
    };
    expect(notificationLoadLabel(mapPoint)).toBe("Sua carga");
    expect(
      notificationLoadLabel({
        name: null,
        pickupAddress: "Rua das Flores, 100 - São Paulo, SP",
        dropoffAddress: "Rua sem cidade",
      }),
    ).toBe("Sua carga");

    const completed = notificationText("load_completed", mapPoint, DEFAULT_APP_URL);
    expect(completed).toContain("Sua carga chegou.");
    expect(completed).not.toContain("Ponto no mapa");
    expect(completed).not.toContain("-23.55");
    expect(completed).not.toContain("Avenida do Porto");

    const pending = notificationText("reward_pending", mapPoint, DEFAULT_APP_URL);
    expect(pending).toContain("Sua carga foi concluída.");
  });

  it.each(KINDS)("has the exact subject of the spec for %s", (kind) => {
    expect(notificationSubject(kind)).toBe(SUBJECTS[kind]);
  });

  it.each(KINDS)("includes the load label, the app link and no full address (%s)", (kind) => {
    const text = notificationText(kind, ADDRESSES, DEFAULT_APP_URL);

    expect(text.toLowerCase()).toContain("carga de são paulo para curitiba");
    expect(text).toContain(`${DEFAULT_APP_URL}/`);
    expect(text).not.toContain("Rua das Flores");
    expect(text).not.toContain("Avenida do Porto");
    expect(text).not.toContain("São Paulo, SP");
  });

  it.each(KINDS)("never leaks coordinates when the addresses are map points (%s)", (kind) => {
    const text = notificationText(
      kind,
      {
        name: null,
        pickupAddress: "Ponto no mapa (-23.55000, -46.63000)",
        dropoffAddress: "Ponto no mapa (-25.42840, -49.27330)",
      },
      DEFAULT_APP_URL,
    );

    expect(text.toLowerCase()).toContain("sua carga");
    expect(text).not.toContain("Ponto no mapa");
    expect(text).not.toContain("-23.55");
    expect(text).not.toContain("-25.4284");
  });

  it("uses the load name between quotes when present and never leaks another field", () => {
    const text = notificationText(
      "load_completed",
      { ...ADDRESSES, name: "Mudança da Ana" },
      DEFAULT_APP_URL,
    );

    expect(text).toContain("Carga “Mudança da Ana” chegou.");
    expect(text).not.toContain("Rua das Flores");
  });

  it("puts the sanitized name between quotes in the body", () => {
    const text = notificationText(
      "driver_linked",
      { ...ADDRESSES, name: "NF\u0000\t4821\nlote 2" },
      DEFAULT_APP_URL,
    );

    expect(text).toContain("Um motorista pegou a carga “NF 4821 lote 2”.");
    expect(text).not.toContain("\n\nNF");
    expect(text).toContain("\n\nAcompanhe no Rastreio Fácil:");
  });

  it("tells the driver the cancelled load no longer accepts the code and links the app", () => {
    const text = notificationText(
      "load_cancelled",
      { ...ADDRESSES, name: "NF 4821" },
      DEFAULT_APP_URL,
    );

    expect(text).toContain("Carga “NF 4821” foi cancelada pelo embarcador.");
    expect(text).toContain("O código desta carga não funciona mais.");
    expect(text).toContain(`Você já pode pegar outra carga no Rastreio Fácil: ${DEFAULT_APP_URL}/`);
    expect(text).not.toContain("R$");
  });

  it("tells the driver the effective review end date and support for reward_held, with no address", () => {
    const text = notificationText(
      "reward_held",
      { ...ADDRESSES, name: "NF 4821" },
      DEFAULT_APP_URL,
      {
        rewardAvailableAt: new Date("2027-01-05T12:00:00.000Z"),
        supportEmail: "suporte@example.com",
      },
    );

    expect(text).toContain("Carga “NF 4821” está com o prêmio em análise até 05/01.");
    expect(text).toContain("O prêmio é liberado nessa data se não houver decisão.");
    expect(text).toContain(
      "Se discordar, responda este e-mail ou escreva para suporte@example.com.",
    );
    expect(text).not.toContain("Rua das Flores");
    expect(text).not.toContain("Avenida do Porto");
  });

  it("tells the driver a pending reward will be reviewed on completion when there is no reward yet", () => {
    const text = notificationText(
      "reward_held",
      { ...ADDRESSES, name: "NF 4821" },
      DEFAULT_APP_URL,
      { supportEmail: "suporte@example.com" },
    );

    expect(text).toContain("Carga “NF 4821” está com o prêmio em análise.");
    expect(text).toContain(
      "Se a carga for concluída, o prêmio fica em análise e é liberado 7 dias depois da conclusão se não houver decisão.",
    );
    expect(text).toContain(
      "Se discordar, responda este e-mail ou escreva para suporte@example.com.",
    );
    expect(text).not.toMatch(/\b\d{2}\/\d{2}\b/);
    expect(text).not.toContain("Rua das Flores");
    expect(text).not.toContain("Avenida do Porto");
  });

  it("shows the reward from RULES in the driver emails", () => {
    expect(notificationText("reward_pending", ADDRESSES, DEFAULT_APP_URL)).toContain("R$ 7,00");
    expect(notificationText("reward_available", ADDRESSES, DEFAULT_APP_URL)).toContain("R$ 7,00");
    expect(notificationText("reward_released", ADDRESSES, DEFAULT_APP_URL)).toContain(
      "o prêmio de R$ 7,00 foi liberado e já está disponível para saque.",
    );
    expect(notificationText("reward_forfeited", ADDRESSES, DEFAULT_APP_URL)).toContain(
      "o prêmio de R$ 7,00 foi retido pelo suporte.",
    );
  });

  it("includes the support message in reward_forfeited and ends with the reply line", () => {
    const text = notificationText(
      "reward_forfeited",
      { ...ADDRESSES, name: "NF 4821" },
      DEFAULT_APP_URL,
      { driverMessage: "A localização não conferiu com a rota." },
    );

    expect(text).toContain("Carga “NF 4821”: o prêmio de R$ 7,00 foi retido pelo suporte.");
    expect(text).toContain("A localização não conferiu com a rota.");
    expect(text.endsWith("Se discordar, responda este e-mail.")).toBe(true);
    expect(text).not.toContain("Rua das Flores");
  });

  it("builds the complete message with the recipient", () => {
    expect(
      notificationMail("driver@example.com", "address_edited", ADDRESSES, DEFAULT_APP_URL),
    ).toEqual({
      to: "driver@example.com",
      subject: SUBJECTS.address_edited,
      text: notificationText("address_edited", ADDRESSES, DEFAULT_APP_URL),
    });
  });
});
