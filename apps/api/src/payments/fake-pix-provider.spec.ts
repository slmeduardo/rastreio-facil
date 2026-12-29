import { Logger } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakePixProvider } from "./fake-pix-provider.js";
import { createPixProvider } from "./payments.module.js";
import { PixProviderRejectedError, PixProviderUnavailableError } from "./pix-errors.js";
import { pixTxid } from "./pix-txid.js";

const LOCAL = {
  nodeEnv: "test",
  databaseUrl: "postgres://localhost:5432/rastreio",
} as const;
const TXID = pixTxid("00000000-0000-4000-8000-000000000001");
const OTHER_TXID = pixTxid("00000000-0000-4000-8000-000000000002");
const REQUEST = { txid: TXID, totalCents: 707, expiresInSeconds: 60 };

describe("FakePixProvider", () => {
  const warn = vi.spyOn(Logger.prototype, "warn");

  beforeEach(() => {
    warn.mockReset().mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("warns once, when created", async () => {
    const provider = new FakePixProvider(LOCAL);
    await provider.createCharge(REQUEST);

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      "PIX_PROVIDER=fake: payments are simulated; no real money moves",
    );
  });

  it("refuses production and remote databases", () => {
    expect(() => new FakePixProvider({ ...LOCAL, nodeEnv: "production" })).toThrow("PIX_PROVIDER");
    expect(
      () => new FakePixProvider({ ...LOCAL, databaseUrl: "postgres://db.example.com/rastreio" }),
    ).toThrow("PIX_PROVIDER");
  });

  it("is what createPixProvider builds for fake", () => {
    const provider = createPixProvider({
      PIX_PROVIDER: "fake",
      NODE_ENV: LOCAL.nodeEnv,
      DATABASE_URL: LOCAL.databaseUrl,
    });

    expect(provider).toBeInstanceOf(FakePixProvider);
    expect(provider.inboundFeeCents(700)).toBe(7);
  });

  it("is idempotent by txid and refuses another amount", async () => {
    const provider = new FakePixProvider(LOCAL);
    const first = await provider.createCharge(REQUEST);

    expect(first.copyPasteCode).toBe(`RASTREIO-SIMULADO-${TXID}`);
    expect(await provider.createCharge(REQUEST)).toEqual(first);
    await expect(provider.createCharge({ ...REQUEST, totalCents: 708 })).rejects.toThrow(
      PixProviderRejectedError,
    );
  });

  it.each([{ txid: "short" }, { totalCents: 0 }, { totalCents: 1.5 }, { expiresInSeconds: 0 }])(
    "refuses %o",
    async (invalid) => {
      const provider = new FakePixProvider(LOCAL);

      await expect(provider.createCharge({ ...REQUEST, ...invalid })).rejects.toThrow(
        PixProviderRejectedError,
      );
    },
  );

  it.each([
    ["unavailable", PixProviderUnavailableError],
    ["rejected", PixProviderRejectedError],
  ] as const)("fails the next creation only (%s)", async (failure, error) => {
    const provider = new FakePixProvider(LOCAL);
    provider.failNextCreate(failure);

    await expect(provider.createCharge(REQUEST)).rejects.toThrow(error);
    await expect(provider.createCharge(REQUEST)).resolves.toBeDefined();
  });

  it("refunds idempotently by refundId with a deterministic return end-to-end id", async () => {
    const provider = new FakePixProvider(LOCAL);
    const first = await provider.refundPayment("E123", 1500, "refund-1");

    expect(first).toMatch(/^[A-Za-z0-9]{1,64}$/);
    expect(await provider.refundPayment("E123", 1500, "refund-1")).toBe(first);
    expect(await provider.refundPayment("E123", 1500, "refund-2")).not.toBe(first);
    await expect(provider.refundPayment("E123", 1400, "refund-1")).rejects.toThrow(
      PixProviderRejectedError,
    );
  });

  it.each([
    ["E123", 0, "refund-1"],
    ["E123", 1.5, "refund-1"],
    ["bad id", 100, "refund-1"],
    ["E123", 100, ""],
  ])("refuses invalid refund arguments %o", async (endToEndId, amountCents, refundId) => {
    const provider = new FakePixProvider(LOCAL);

    await expect(provider.refundPayment(endToEndId, amountCents, refundId)).rejects.toThrow(
      PixProviderRejectedError,
    );
  });

  it.each([
    ["unavailable", PixProviderUnavailableError],
    ["rejected", PixProviderRejectedError],
    ["timeout", Error],
  ] as const)("fails the next refund only (%s)", async (failure, error) => {
    const provider = new FakePixProvider(LOCAL);
    provider.failNextRefund(failure);

    const failed = provider.refundPayment("E123", 1500, "refund-1");
    if (failure === "timeout") {
      await expect(failed).rejects.toThrow("Pix provider request timed out");
    } else {
      await expect(failed).rejects.toThrow(error);
    }
    await expect(provider.refundPayment("E123", 1500, "refund-1")).resolves.toBeDefined();
  });

  it("drops, on creation, the charges expired for more than an hour", async () => {
    vi.useFakeTimers();
    const provider = new FakePixProvider(LOCAL);
    await provider.createCharge(REQUEST);

    vi.advanceTimersByTime(60_000 + 60 * 60 * 1000);
    await provider.createCharge({ ...REQUEST, txid: OTHER_TXID });
    expect(provider.chargeFor(TXID)).toBeDefined();

    vi.advanceTimersByTime(1);
    await provider.createCharge({ ...REQUEST, txid: OTHER_TXID });
    expect(provider.chargeFor(TXID)).toBeUndefined();
  });
});
