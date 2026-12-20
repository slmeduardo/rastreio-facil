import type { Load } from "@rastreio/shared";
import { act, render, screen } from "@testing-library/react-native";
import { formatCountdown, PixPayment } from "./pix-payment";

type Pix = NonNullable<Load["pix"]>;

const NOW = new Date("2026-12-18T12:00:00.000Z").getTime();
const EXPIRES_IN = 29 * 60_000 + 41_000;

function makePix(overrides: Partial<Pix> = {}): Pix {
  return {
    status: "pending",
    baseCents: 1500,
    feeCents: 15,
    totalCents: 1515,
    copyPasteCode: "000201-fake-code",
    expiresAt: new Date(NOW + EXPIRES_IN).toISOString(),
    returned: false,
    ...overrides,
  };
}

async function pass(ms = 0): Promise<void> {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

async function renderPix(pix: Pix): Promise<void> {
  await render(<PixPayment pix={pix} />);
  // The QR draws after the qrcode promise settles.
  await pass(0);
}

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
});

afterEach(() => {
  jest.useRealTimers();
});

describe("AC-04.6 — Pix com QR", () => {
  it("AC-04.6 mostra QR, copia e cola, total e contagem que anda a cada segundo e vence", async () => {
    await renderPix(makePix());

    expect(screen.getByText("Aguardando o Pix")).toBeOnTheScreen();
    expect(screen.getByText("valor")).toBeOnTheScreen();
    expect(screen.getByText("vence em")).toBeOnTheScreen();
    expect(screen.getByText(/R\$\s15,15/)).toBeOnTheScreen();
    expect(screen.getByText("29:41")).toBeOnTheScreen();
    expect(screen.getByLabelText("QR Code do Pix")).toBeOnTheScreen();
    expect(screen.getByText("000201-fake-code")).toBeOnTheScreen();

    await pass(1_000);
    expect(screen.getByText("29:40")).toBeOnTheScreen();
    expect(screen.queryByText("29:41")).toBeNull();

    await pass(29 * 60_000 + 40_000);
    expect(
      screen.getByText("Prazo do Pix acabou. Se você pagou agora, aguarde a confirmação."),
    ).toBeOnTheScreen();
    expect(screen.queryByText(/Nada foi cobrado/)).toBeNull();
    expect(screen.queryByLabelText("QR Code do Pix")).toBeNull();
    expect(screen.queryByText("000201-fake-code")).toBeNull();
    expect(screen.queryByRole("button", { name: /Copiar/ })).toBeNull();
  });

  it("AC-04.6 status expired mostra o aviso direto, sem QR nem copia e cola", async () => {
    // Even with a future deadline, an already expired Pix is shown as expired.
    await renderPix(makePix({ status: "expired" }));

    expect(screen.getByText(/Pix vencido/)).toBeOnTheScreen();
    expect(screen.getByText(/Nada foi cobrado\. Crie outra carga\.?/)).toBeOnTheScreen();
    expect(screen.queryByLabelText("QR Code do Pix")).toBeNull();
    expect(screen.queryByText("000201-fake-code")).toBeNull();
  });

  it("AC-04.6 sem copia e cola mostra 'Gerando o Pix…'", async () => {
    await renderPix(makePix({ copyPasteCode: null }));

    expect(screen.getByText("Gerando o Pix…")).toBeOnTheScreen();
    expect(screen.queryByLabelText("QR Code do Pix")).toBeNull();
    expect(screen.queryByText("000201-fake-code")).toBeNull();
  });
});

describe("AC-04.6 — formatCountdown", () => {
  it("AC-04.6 formata mm:ss e nunca passa de 00:00", () => {
    expect(formatCountdown(EXPIRES_IN)).toBe("29:41");
    expect(formatCountdown(61_000)).toBe("01:01");
    expect(formatCountdown(0)).toBe("00:00");
    expect(formatCountdown(-1_000)).toBe("00:00");
  });
});

describe("AC-24.8 — Pix vencido sem a API", () => {
  it("AC-24.8 pending com o relógio zerado mostra Prazo do Pix acabou até a API dizer expired", async () => {
    const view = await render(<PixPayment pix={makePix()} />);
    await pass(0);
    await pass(EXPIRES_IN);

    expect(
      screen.getByText("Prazo do Pix acabou. Se você pagou agora, aguarde a confirmação."),
    ).toBeOnTheScreen();
    expect(screen.queryByText(/Nada foi cobrado/)).toBeNull();
    expect(screen.queryByText(/Pix vencido/)).toBeNull();

    await view.rerender(<PixPayment pix={makePix({ status: "expired" })} />);
    await pass(0);

    expect(screen.getByText("Pix vencido. Nada foi cobrado. Crie outra carga.")).toBeOnTheScreen();
    expect(screen.queryByText(/Prazo do Pix acabou/)).toBeNull();
  });
});
