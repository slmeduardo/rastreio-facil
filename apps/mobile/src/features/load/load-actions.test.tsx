import type { Load } from "@rastreio/shared";
import { act } from "@testing-library/react-native";
import { fireEvent, screen, within } from "expo-router/testing-library";
import { createTestStore, flush, renderWithAuth, SHIPPER_SESSION } from "@/test/render-with-auth";
import { LoadActions } from "./load-actions";

const LOAD_ID = "1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d";

function makeLoad(overrides: Partial<Load> = {}): Load {
  return {
    id: LOAD_ID,
    status: "paid",
    outcome: null,
    name: null,
    priceCents: 1500,
    creditAppliedCents: 0,
    pickup: { address: "Avenida Paulista, 1000 - São Paulo, SP", lat: -23.5, lng: -46.6 },
    dropoff: { address: "Porto de Santos - Santos, SP", lat: -23.9, lng: -46.3 },
    createdAt: "2026-12-07T12:00:00.000Z",
    paidAt: "2026-12-07T12:05:00.000Z",
    code: "K7PM4QXR9TWD",
    pix: null,
    timeline: [],
    live: null,
    driverFirstName: null,
    ...overrides,
  };
}

const ACTIONS = ["Cancelar carga", "Liberar motorista", "Encerrar carga"] as const;

const norm = (text: string): string =>
  text
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();

function textOf(node: unknown): string {
  if (typeof node === "string") {
    return node;
  }
  if (Array.isArray(node)) {
    return node.map(textOf).join(" ");
  }
  if (node !== null && typeof node === "object" && "children" in node) {
    return textOf((node as { children?: unknown }).children);
  }
  return "";
}

async function renderActions(load: Load) {
  const { store, http } = createTestStore({ session: SHIPPER_SESSION });
  const onChanged = jest.fn();
  await renderWithAuth(store, {
    initialUrl: "/load-actions-probe",
    routes: { "(app)/load-actions-probe": () => <LoadActions load={load} onChanged={onChanged} /> },
  });
  return { http, onChanged };
}

async function press(name: string): Promise<void> {
  await fireEvent.press(screen.getByRole("button", { name }));
  await flush();
}

async function pressInDialog(dialog: ReturnType<typeof dialogFor>, name: string): Promise<void> {
  await fireEvent.press(within(dialog).getByRole("button", { name }));
  await flush();
}

function dialogFor(title: string) {
  const heading = screen.getByRole("header", { name: title });
  let node = heading.parent;
  while (node !== null && node.props.accessibilityViewIsModal !== true) {
    node = node.parent;
  }
  if (node === null) {
    throw new Error(`no modal dialog for ${title}`);
  }
  return node;
}

describe("AC-04.10 — Ações com confirmação", () => {
  it.each<[string, Partial<Load>, string[]]>([
    ["aguardando pagamento", { status: "awaiting_payment", paidAt: null, code: null }, []],
    ["Pix vencido", { status: "payment_expired", paidAt: null, code: null }, []],
    ["paga", { status: "paid" }, ["Cancelar carga"]],
    [
      "vinculada sem troca disponível",
      { status: "linked", code: null, canReleaseDriver: false },
      ["Cancelar carga"],
    ],
    [
      "vinculada com troca disponível",
      { status: "linked", code: null, canReleaseDriver: true },
      ["Cancelar carga", "Liberar motorista"],
    ],
    ["em rastreio", { status: "tracking", code: null }, ["Encerrar carga"]],
    ["encerrada", { status: "closed", outcome: "completed", code: null }, []],
  ])("AC-04.10 %s mostra só as ações válidas naquele estado", async (_state, overrides, shown) => {
    await renderActions(makeLoad(overrides));

    for (const name of ACTIONS) {
      if (shown.includes(name)) {
        expect(screen.getByRole("button", { name })).toBeOnTheScreen();
      } else {
        expect(screen.queryByRole("button", { name })).toBeNull();
      }
    }
  });

  it("AC-24.4 carga paga com Pix devolvido não mostra Cancelar carga", async () => {
    await renderActions(
      makeLoad({
        status: "paid",
        code: null,
        pix: {
          status: "paid",
          baseCents: 1500,
          feeCents: 15,
          totalCents: 1515,
          copyPasteCode: "000201-fake-code",
          expiresAt: "2026-12-07T12:30:00.000Z",
          returned: true,
        },
      }),
    );

    expect(screen.queryByRole("button", { name: "Cancelar carga" })).toBeNull();
  });

  it("AC-24.3 passado o prazo de rastreio Encerrar carga some", async () => {
    const past = new Date(Date.now() - 60_000).toISOString();
    const resultBy = new Date(Date.now() + 96 * 3_600_000).toISOString();
    await renderActions(
      makeLoad({ status: "tracking", code: null, trackingEndsAt: past, resultBy }),
    );

    expect(screen.queryByRole("button", { name: "Encerrar carga" })).toBeNull();
  });

  it("AC-04.10 cancelar abre o diálogo, Voltar não chama a API e confirmar chama uma vez e avisa depois da resposta", async () => {
    const { http, onChanged } = await renderActions(makeLoad({ status: "paid" }));
    const route = `POST /loads/${LOAD_ID}/cancel`;
    http.script(route, "hold");

    await press("Cancelar carga");
    const dialog = dialogFor("Cancelar a carga?");
    const dialogText = norm(textOf(dialog));
    expect(dialogText).toContain("Cancelar a carga?");
    expect(dialogText).toContain(
      "R$ 15,00 viram crédito para outra carga. A taxa do Pix não volta, e o crédito não pode ser sacado.",
    );
    expect(
      within(dialog).getByRole("button", { name: "Confirmar cancelamento" }),
    ).toBeOnTheScreen();
    expect(http.callsTo(route)).toHaveLength(0);

    await pressInDialog(dialog, "Voltar");
    expect(screen.queryByRole("header", { name: "Cancelar a carga?" })).toBeNull();
    expect(http.callsTo(route)).toHaveLength(0);
    expect(onChanged).not.toHaveBeenCalled();

    await press("Cancelar carga");
    await pressInDialog(dialogFor("Cancelar a carga?"), "Confirmar cancelamento");
    expect(http.callsTo(route)).toHaveLength(1);
    expect(onChanged).not.toHaveBeenCalled();

    const held = http.callsTo(route)[0];
    if (held === undefined) {
      throw new Error("no cancel request");
    }
    const cancelled = makeLoad({
      status: "closed",
      outcome: "cancelled",
      code: null,
      timeline: [{ kind: "closed", at: "2026-12-07T18:05:00.000Z" }],
    });
    await act(async () => held.answer({ status: 200, body: cancelled }));
    await flush();
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("AC-04.10 liberar o motorista mostra as consequências fixadas e confirma a rota certa", async () => {
    const { http, onChanged } = await renderActions(
      makeLoad({ status: "linked", code: null, canReleaseDriver: true }),
    );
    const route = `POST /loads/${LOAD_ID}/release-driver`;
    http.script(route, "hold");

    await press("Liberar motorista");
    const dialog = dialogFor("Liberar o motorista?");
    const dialogText = norm(textOf(dialog));
    expect(dialogText).toContain("Liberar o motorista?");
    expect(dialogText).toContain(
      "O motorista sai da carga e um novo código é gerado. Só há uma troca por carga.",
    );
    expect(within(dialog).getByRole("button", { name: "Confirmar liberação" })).toBeOnTheScreen();

    await pressInDialog(dialog, "Voltar");
    expect(screen.queryByRole("header", { name: "Liberar o motorista?" })).toBeNull();
    expect(http.callsTo(route)).toHaveLength(0);
    expect(onChanged).not.toHaveBeenCalled();

    await press("Liberar motorista");
    await pressInDialog(dialogFor("Liberar o motorista?"), "Confirmar liberação");
    expect(http.callsTo(route)).toHaveLength(1);
    expect(onChanged).not.toHaveBeenCalled();

    const held = http.callsTo(route)[0];
    if (held === undefined) {
      throw new Error("no release request");
    }
    await act(async () =>
      held.answer({
        status: 200,
        body: makeLoad({ status: "paid", code: "ZZZZZZZZ2345" }),
      }),
    );
    await flush();
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("AC-04.10 encerrar a carga mostra as consequências fixadas e confirma a rota certa", async () => {
    const { http, onChanged } = await renderActions(makeLoad({ status: "tracking", code: null }));
    const route = `POST /loads/${LOAD_ID}/close`;
    http.script(route, "hold");

    await press("Encerrar carga");
    const dialog = dialogFor("Encerrar a carga?");
    const dialogText = norm(textOf(dialog));
    expect(dialogText).toContain("Encerrar a carga?");
    expect(dialogText).toContain(
      "Confirma que a carga chegou? O motorista recebe R$ 7,00 e o rastreio termina agora.",
    );
    expect(
      within(dialog).getByRole("button", { name: "Confirmar encerramento" }),
    ).toBeOnTheScreen();

    await pressInDialog(dialog, "Voltar");
    expect(screen.queryByRole("header", { name: "Encerrar a carga?" })).toBeNull();
    expect(http.callsTo(route)).toHaveLength(0);
    expect(onChanged).not.toHaveBeenCalled();

    await press("Encerrar carga");
    await pressInDialog(dialogFor("Encerrar a carga?"), "Confirmar encerramento");
    expect(http.callsTo(route)).toHaveLength(1);
    expect(onChanged).not.toHaveBeenCalled();

    const held = http.callsTo(route)[0];
    if (held === undefined) {
      throw new Error("no close request");
    }
    await act(async () =>
      held.answer({
        status: 200,
        body: makeLoad({
          status: "closed",
          outcome: "completed",
          code: null,
          timeline: [{ kind: "closed", at: "2026-12-07T18:05:00.000Z" }],
        }),
      }),
    );
    await flush();
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("AC-04.10 recusa da API (409) aparece como alerta e ainda chama onChanged", async () => {
    const { http, onChanged } = await renderActions(makeLoad({ status: "paid" }));
    const route = `POST /loads/${LOAD_ID}/cancel`;
    http.script(route, { status: 409, body: { code: "load_not_cancellable" } });

    await press("Cancelar carga");
    await pressInDialog(dialogFor("Cancelar a carga?"), "Confirmar cancelamento");

    expect(http.callsTo(route)).toHaveLength(1);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Esta carga não pode mais ser cancelada. Se precisar, fale com o suporte.",
    );
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("AC-04.10 depois de uma ação aceita, nenhuma ação aparece até a carga voltar mudada (sem cancelar duas vezes)", async () => {
    const { http, onChanged } = await renderActions(makeLoad({ status: "paid" }));
    http.script(`POST /loads/${LOAD_ID}/cancel`, {
      status: 200,
      body: makeLoad({ status: "closed", outcome: "cancelled", code: null }),
    });

    await press("Cancelar carga");
    await pressInDialog(dialogFor("Cancelar a carga?"), "Confirmar cancelamento");

    expect(onChanged).toHaveBeenCalledTimes(1);
    for (const name of ACTIONS) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
  });

  it("AC-04.10 depois de um 429 o diálogo reaberto não confirma até a espera acabar", async () => {
    const { http } = await renderActions(makeLoad({ status: "paid" }));
    const route = `POST /loads/${LOAD_ID}/cancel`;
    http.script(route, {
      status: 429,
      body: { code: "too_many_attempts" },
      headers: { "Retry-After": "30" },
    });

    await press("Cancelar carga");
    await pressInDialog(dialogFor("Cancelar a carga?"), "Confirmar cancelamento");
    await press("Cancelar carga");

    expect(
      within(dialogFor("Cancelar a carga?")).getByRole("button", {
        name: "Confirmar cancelamento",
      }),
    ).toBeDisabled();
    expect(http.callsTo(route)).toHaveLength(1);
  });
});

describe("AC-06.5 — Corrigir endereços", () => {
  it.each<[string, Partial<Load>, string | null]>([
    [
      "paga com 2 correções",
      { status: "paid", addressEditsLeft: 2 },
      "2 correções restantes, antes do rastreio",
    ],
    [
      "vinculada com 1 correção",
      { status: "linked", code: null, addressEditsLeft: 1 },
      "1 correção restante, antes do rastreio",
    ],
    ["paga sem correções", { status: "paid", addressEditsLeft: 0 }, null],
    ["em rastreio", { status: "tracking", code: null, addressEditsLeft: 2 }, null],
  ])("AC-06.5 %s", async (_state, overrides, caption) => {
    await renderActions(makeLoad(overrides));

    if (caption === null) {
      expect(screen.queryByRole("button", { name: "Corrigir endereços" })).toBeNull();
      return;
    }
    expect(screen.getByRole("button", { name: "Corrigir endereços" })).toBeOnTheScreen();
    expect(screen.getByText(caption)).toBeOnTheScreen();
  });
});
