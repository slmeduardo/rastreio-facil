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
  address_edited: "O embarcador corrigiu um endereço",
  driver_released: "Você foi liberado da carga",
  reward_available: "Seus R$ 7,00 já podem ser sacados",
};

const KINDS = Object.keys(SUBJECTS) as NotificationKind[];

describe("notification texts (part 08)", () => {
  it("derives the city the same way the app does", () => {
    expect(cityOf("Rua das Flores, 100 - São Paulo, SP")).toBe("São Paulo");
    expect(cityOf("Rua sem cidade")).toBe("Rua sem cidade");
  });

  it("uses the load name, or 'Carga de {cidade} para {cidade}'", () => {
    expect(notificationLoadLabel(ADDRESSES)).toBe("Carga de São Paulo para Curitiba");
    expect(notificationLoadLabel({ ...ADDRESSES, name: "Mudança da Ana" })).toBe("Mudança da Ana");
    expect(notificationLoadLabel({ ...ADDRESSES, name: "   " })).toBe(
      "Carga de São Paulo para Curitiba",
    );
  });

  it.each(KINDS)("has the exact subject of the spec for %s", (kind) => {
    expect(notificationSubject(kind)).toBe(SUBJECTS[kind]);
  });

  it.each(KINDS)("includes the load label, the app link and no full address (%s)", (kind) => {
    const text = notificationText(kind, ADDRESSES, DEFAULT_APP_URL);

    expect(text).toContain("Carga de São Paulo para Curitiba");
    expect(text).toContain(`${DEFAULT_APP_URL}/`);
    expect(text).not.toContain("Rua das Flores");
    expect(text).not.toContain("Avenida do Porto");
    expect(text).not.toContain("São Paulo, SP");
  });

  it("uses the load name when present and never leaks another field", () => {
    const text = notificationText(
      "load_completed",
      { ...ADDRESSES, name: "Mudança da Ana" },
      DEFAULT_APP_URL,
    );

    expect(text).toContain("Mudança da Ana");
    expect(text).not.toContain("Rua das Flores");
  });

  it("shows the reward from RULES in the driver emails", () => {
    expect(notificationText("reward_pending", ADDRESSES, DEFAULT_APP_URL)).toContain("R$ 7,00");
    expect(notificationText("reward_available", ADDRESSES, DEFAULT_APP_URL)).toContain("R$ 7,00");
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
