import type { DriverActiveLoad } from "@rastreio/shared";
import { fireEvent, screen } from "expo-router/testing-library";
import { createTestStore, DRIVER_SESSION, flush, renderWithAuth } from "@/test/render-with-auth";

const NONE: DriverActiveLoad = { load: null };
const LINKED: DriverActiveLoad = {
  load: {
    id: "1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d",
    status: "linked",
    name: null,
    pickup: { address: "Avenida Paulista, 1000", lat: -23.5, lng: -46.6 },
    dropoff: { address: "Porto de Santos", lat: -23.9, lng: -46.3 },
    rewardCents: 700,
  },
};

it("links the pasted code and shows the load with the reward", async () => {
  const { store, http } = createTestStore({ session: DRIVER_SESSION });
  http.script("GET /driver/load", { status: 200, body: NONE }, { status: 200, body: LINKED });
  http.script("POST /driver/load", { status: 200, body: LINKED });
  await renderWithAuth(store, { initialUrl: "/" });

  await fireEvent.changeText(screen.getByLabelText("Código da carga"), "abcd-efgh-2345");
  await fireEvent.press(screen.getByRole("button", { name: "Vincular carga" }));
  await flush();

  const [sent] = http.callsTo("POST /driver/load");
  expect(JSON.parse(sent?.init.body ?? "")).toEqual({ code: "ABCDEFGH2345" });
  expect(screen.getByText(/R\$\s7,00 se você concluir esta carga/)).toBeOnTheScreen();
  expect(screen.getByText("Entrega: Porto de Santos")).toBeOnTheScreen();
});
