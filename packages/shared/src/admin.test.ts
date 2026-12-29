import { describe, expect, it } from "vitest";
import {
  createMoneyRequestSchema,
  decideMoneyRequestSchema,
  MONEY_REQUEST_KINDS,
  MONEY_REQUEST_STATUSES,
  moneyRequestListResponseSchema,
  moneyRequestSchema,
  reasonRequiredSchema,
} from "./admin.ts";
import { RULES } from "./rules.ts";

const LOAD_ID = "1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d";
const USER_ID = "2a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d";
const REQUEST_ID = "3a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d";
const ADMIN_ID = "4a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d";
const AT = "2026-12-29T12:00:00.000Z";

describe("money request contracts (Part 28)", () => {
  it("lists every kind and status from the spec", () => {
    expect(MONEY_REQUEST_KINDS).toEqual([
      "reward_hold_decision",
      "pix_refund",
      "credit_refund",
      "reserve_payout",
      "outcome_correction",
    ]);
    expect(MONEY_REQUEST_STATUSES).toEqual([
      "pending",
      "executed",
      "rejected",
      "cancelled",
      "failed",
      "expired",
    ]);
  });

  it("accepts a reward_hold_decision release without driverMessage", () => {
    const body = {
      kind: "reward_hold_decision",
      reason: "  Tentativa de fraude confirmada  ",
      loadId: LOAD_ID,
      decision: "release",
    };
    expect(createMoneyRequestSchema.parse(body)).toEqual({
      ...body,
      reason: "Tentativa de fraude confirmada",
    });
  });

  it("requires driverMessage for a release or forfeit decision when forfeiting", () => {
    expect(
      createMoneyRequestSchema.safeParse({
        kind: "reward_hold_decision",
        reason: "Fraude confirmada",
        loadId: LOAD_ID,
        decision: "forfeit",
      }).success,
    ).toBe(false);

    const forfeit = {
      kind: "reward_hold_decision",
      reason: "Fraude confirmada",
      loadId: LOAD_ID,
      decision: "forfeit",
      driverMessage: "  O comprovante não confere.  ",
    };
    expect(createMoneyRequestSchema.parse(forfeit)).toEqual({
      ...forfeit,
      driverMessage: "O comprovante não confere.",
    });
  });

  it("refuses a driverMessage longer than the rule and a blank one", () => {
    for (const driverMessage of [
      " ",
      "x".repeat(RULES.MONEY_REQUEST_DRIVER_MESSAGE_MAX_LENGTH + 1),
    ]) {
      expect(
        createMoneyRequestSchema.safeParse({
          kind: "reward_hold_decision",
          reason: "Fraude confirmada",
          loadId: LOAD_ID,
          decision: "forfeit",
          driverMessage,
        }).success,
      ).toBe(false);
    }
  });

  it.each([
    [
      "pix_refund",
      { kind: "pix_refund", reason: "Pix repetido", paymentEndToEndId: "E1234567890" },
    ],
    ["credit_refund", { kind: "credit_refund", reason: "Carga cancelada", loadId: LOAD_ID }],
    [
      "reserve_payout",
      { kind: "reserve_payout", reason: "Ajuda humanitária", userId: USER_ID, amountCents: 3000 },
    ],
    [
      "outcome_correction",
      { kind: "outcome_correction", reason: "Comprovante por e-mail", loadId: LOAD_ID },
    ],
  ])("accepts a valid %s request", (_kind, body) => {
    expect(createMoneyRequestSchema.parse(body)).toEqual(body);
  });

  it.each<[string, unknown]>([
    [
      "a pix_refund with an invalid end-to-end id",
      { kind: "pix_refund", reason: "Pix repetido", paymentEndToEndId: "E-123" },
    ],
    [
      "a pix_refund with more than 64 chars",
      { kind: "pix_refund", reason: "Pix repetido", paymentEndToEndId: "E".repeat(65) },
    ],
    [
      "a reserve_payout of zero",
      { kind: "reserve_payout", reason: "Ajuda", userId: USER_ID, amountCents: 0 },
    ],
    [
      "a reserve_payout above the rule",
      {
        kind: "reserve_payout",
        reason: "Ajuda",
        userId: USER_ID,
        amountCents: RULES.RESERVE_PAYOUT_MAX_CENTS + 1,
      },
    ],
    [
      "a reserve_payout with a fractional amount",
      { kind: "reserve_payout", reason: "Ajuda", userId: USER_ID, amountCents: 10.5 },
    ],
    ["a credit_refund without loadId", { kind: "credit_refund", reason: "Carga cancelada" }],
    ["a create body with an unknown kind", { kind: "refund_all", reason: "Tudo errado" }],
    [
      "a create body with an extra property",
      { kind: "credit_refund", reason: "Carga cancelada", loadId: LOAD_ID, extra: true },
    ],
    [
      "a create body with a blank reason",
      { kind: "credit_refund", reason: "   ", loadId: LOAD_ID },
    ],
    [
      "a create body with a reason over 500 chars",
      { kind: "credit_refund", reason: "x".repeat(501), loadId: LOAD_ID },
    ],
  ])("refuses %s", (_label, body) => {
    expect(createMoneyRequestSchema.safeParse(body).success).toBe(false);
  });

  it("accepts approve with or without a reason and refuses a blank reason", () => {
    expect(decideMoneyRequestSchema.parse({})).toEqual({});
    expect(decideMoneyRequestSchema.parse({ reason: " Aprovado " })).toEqual({
      reason: "Aprovado",
    });
    expect(decideMoneyRequestSchema.safeParse({ reason: " " }).success).toBe(false);
    expect(decideMoneyRequestSchema.safeParse({ reason: "x".repeat(501) }).success).toBe(false);
    expect(decideMoneyRequestSchema.safeParse({ reason: "Ok", extra: true }).success).toBe(false);
  });

  it("requires a 1 to 500 char reason for reject and cancel", () => {
    expect(reasonRequiredSchema.parse({ reason: " Duplicado " })).toEqual({
      reason: "Duplicado",
    });
    expect(reasonRequiredSchema.safeParse({}).success).toBe(false);
    expect(reasonRequiredSchema.safeParse({ reason: "   " }).success).toBe(false);
    expect(reasonRequiredSchema.safeParse({ reason: "x".repeat(501) }).success).toBe(false);
    expect(reasonRequiredSchema.safeParse({ reason: "Ok", extra: true }).success).toBe(false);
  });

  it("parses a MoneyRequest response and its list", () => {
    const request = {
      id: REQUEST_ID,
      kind: "reserve_payout",
      status: "pending",
      amountCents: 3000,
      target: { userId: USER_ID },
      reason: "Ajuda humanitária",
      driverMessage: null,
      requestedBy: { id: ADMIN_ID, emailMasked: "ed***@gm***.com" },
      decidedBy: null,
      createdAt: AT,
      notBefore: "2026-12-30T12:00:00.000Z",
      decidedAt: null,
      failureCode: null,
    };
    expect(moneyRequestSchema.parse(request)).toEqual(request);
    expect(moneyRequestSchema.safeParse({ ...request, extra: true }).success).toBe(false);
    expect(
      moneyRequestSchema.safeParse({ ...request, target: { loadId: LOAD_ID, extra: 1 } }).success,
    ).toBe(false);

    expect(
      moneyRequestListResponseSchema.parse({ requests: [request], superadminCount: 1 }),
    ).toEqual({ requests: [request], superadminCount: 1 });
    expect(
      moneyRequestListResponseSchema.safeParse({ requests: [], superadminCount: -1 }).success,
    ).toBe(false);
  });
});
