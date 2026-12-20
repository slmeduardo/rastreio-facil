import type { DriverLoad, ReceiptRequest } from "@rastreio/shared";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import type { CameraView } from "expo-camera";
import type { Ref, RefObject } from "react";
import { Linking, type StyleProp, type ViewStyle } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AuthProvider } from "@/features/auth/auth-context";
import { type ReceiptFlow, useReceipt } from "@/features/tracking/receipt-flow";
import { createTestStore, DRIVER_SESSION } from "@/test/render-with-auth";
import { ReceiptCamera } from "./receipt-camera";

const mockTakePictureAsync = jest.fn();
const mockRequestPermission = jest.fn();
const mockFileDelete = jest.fn();
const mockPermission: { granted: boolean } = { granted: true };

jest.mock("expo-file-system", () => ({
  File: class {
    uri: string;
    constructor(uri: string) {
      this.uri = uri;
    }
    delete(): void {
      mockFileDelete(this.uri);
    }
  },
}));

jest.mock("expo-camera", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  const { View: NativeView } = jest.requireActual<typeof import("react-native")>("react-native");
  const CameraView = React.forwardRef(function MockCameraView(
    props: { style?: StyleProp<ViewStyle> },
    ref: Ref<{ takePictureAsync: (options: unknown) => Promise<unknown> }>,
  ) {
    React.useImperativeHandle(ref, () => ({
      takePictureAsync: (options: unknown) => mockTakePictureAsync(options),
    }));
    return React.createElement(NativeView, { testID: "camera-preview", style: props.style });
  });
  return {
    CameraView,
    useCameraPermissions: () => [mockPermission, mockRequestPermission],
  };
});

const mockCurrentPosition = jest.fn(async (_signal?: AbortSignal) => ({
  lat: -23.9,
  lng: -46.3,
  isMocked: false,
  timestamp: 1_767_609_600_000,
  isLastKnown: false,
}));

jest.mock("@/features/tracking/location-updates", () => ({
  requestLocationPermission: jest.fn(async () => true),
  requestForegroundLocationPermission: jest.fn(async () => true),
  hasLocationPermission: jest.fn(async () => true),
  startLocationUpdates: jest.fn(async () => {}),
  stopLocationUpdates: jest.fn(async () => {}),
  currentPosition: (signal?: AbortSignal) => mockCurrentPosition(signal),
}));

let mockStoredReceipt: ReceiptRequest | null = null;
const mockSetReceipt = jest.fn(async (_loadId: string, receipt: ReceiptRequest) => {
  mockStoredReceipt = receipt;
  return true;
});
const mockGetReceipt = jest.fn(async (): Promise<ReceiptRequest | null> => mockStoredReceipt);

jest.mock("@/features/tracking/tracking-store", () => ({
  trackingStore: {
    getActive: jest.fn(async () => null),
    setActive: jest.fn(async () => {}),
    setLoadSnapshot: jest.fn(async () => {}),
    getLoadSnapshot: jest.fn(async () => null),
    removeLoadSnapshot: jest.fn(async () => {}),
    add: jest.fn(async () => {}),
    oldest: jest.fn(async () => []),
    remove: jest.fn(async () => {}),
    setReceipt: (loadId: string, receipt: ReceiptRequest) => mockSetReceipt(loadId, receipt),
    getReceipt: () => mockGetReceipt(),
    removeReceipt: jest.fn(async () => {}),
    setReceiptRefusal: jest.fn(async () => {}),
    getReceiptRefusal: jest.fn(async () => null),
    removeReceiptRefusal: jest.fn(async () => {}),
    clear: jest.fn(async () => {}),
    count: jest.fn(async () => 0),
  },
}));

const mockUploadPending = jest.fn(async () => "sent");
const mockUploadQueue = jest.fn(async () => "sent");

jest.mock("@/features/tracking/upload-queue", () => ({
  uploadPending: () => mockUploadPending(),
  uploadQueue: () => mockUploadQueue(),
  endTracking: jest.fn(async () => {}),
}));

const METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

function makeFlow(overrides: Partial<ReceiptFlow> = {}): ReceiptFlow {
  const cameraRef: RefObject<CameraView | null> = { current: null };
  const base: ReceiptFlow = {
    cameraRef,
    cameraOpen: false,
    queuedAt: null,
    stored: false,
    busy: false,
    opening: false,
    problem: null,
    refusal: null,
    stillQueued: false,
    openCamera: jest.fn(async () => {}),
    closeCamera: jest.fn(),
    takePhoto: jest.fn(async () => {}),
    send: jest.fn(async () => {}),
    refreshStored: jest.fn(async () => {}),
    clearProblem: jest.fn(),
  };
  return { ...base, ...overrides };
}

async function renderCamera(
  flow: ReceiptFlow,
  distanceToDropoff: number | null = null,
): Promise<void> {
  await render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <ReceiptCamera flow={flow} distanceToDropoff={distanceToDropoff} />
    </SafeAreaProvider>,
  );
}

let openSettings: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  mockPermission.granted = true;
  mockRequestPermission.mockResolvedValue({ granted: true });
  mockFileDelete.mockClear();
  mockTakePictureAsync.mockResolvedValue({ base64: "/9j/", uri: "file:///cache/photo.jpg" });
  mockCurrentPosition.mockResolvedValue({
    lat: -23.9,
    lng: -46.3,
    isMocked: false,
    timestamp: 1_767_609_600_000,
    isLastKnown: false,
  });
  mockUploadPending.mockResolvedValue("sent");
  mockStoredReceipt = null;
  openSettings = jest.spyOn(Linking, "openSettings").mockResolvedValue(undefined);
});

afterEach(() => {
  openSettings.mockRestore();
});

describe("AC-05.8 — Canhoto", () => {
  it("idle asks for the receipt photo and opens the camera", async () => {
    const openCamera = jest.fn(async () => {});
    await renderCamera(makeFlow({ openCamera }));

    expect(screen.getByText("Entregou? Envie o canhoto.")).toBeOnTheScreen();
    const button = screen.getByRole("button", { name: "Fotografar canhoto" });
    expect(button).toBeOnTheScreen();

    await fireEvent.press(button);
    expect(openCamera).toHaveBeenCalledTimes(1);
  });

  it("open camera shows the frame hint and calls the shutter and cancel actions", async () => {
    const takePhoto = jest.fn(async () => {});
    const closeCamera = jest.fn();
    await renderCamera(makeFlow({ cameraOpen: true, takePhoto, closeCamera }));

    expect(screen.getByText("Enquadre o canhoto inteiro")).toBeOnTheScreen();
    const shutter = screen.getByRole("button", { name: "Tirar foto e enviar" });
    expect(shutter).toBeEnabled();

    await fireEvent.press(shutter);
    expect(takePhoto).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByRole("button", { name: "Cancelar" }));
    expect(closeCamera).toHaveBeenCalledTimes(1);
  });

  it("open camera disables the shutter while busy", async () => {
    const takePhoto = jest.fn(async () => {});
    const closeCamera = jest.fn();
    await renderCamera(makeFlow({ cameraOpen: true, busy: true, takePhoto, closeCamera }));

    const shutter = screen.getByRole("button", { name: "Tirar foto e enviar" });
    expect(shutter).toBeDisabled();
    await fireEvent.press(shutter);
    expect(takePhoto).not.toHaveBeenCalled();
  });

  it("too_far explains the 2 km limit and Tentar de novo clears the problem", async () => {
    const clearProblem = jest.fn();
    await renderCamera(makeFlow({ problem: "too_far", clearProblem }));

    expect(screen.getByRole("header", { name: "Você está longe do destino" })).toBeOnTheScreen();
    expect(screen.getByText("A foto precisa ser tirada a até 2 km do destino.")).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(clearProblem).toHaveBeenCalledTimes(1);
  });

  it("locks the idle receipt state when the known distance is over 2 km, with no primary button", async () => {
    await renderCamera(makeFlow(), 2500);

    expect(screen.getByText("A foto precisa ser tirada a até 2 km do destino.")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Fotografar canhoto" })).toBeNull();
  });

  it("gps problem explains the missing position and Tentar de novo clears it", async () => {
    const clearProblem = jest.fn();
    await renderCamera(makeFlow({ problem: "gps", clearProblem }));

    expect(screen.getByRole("header", { name: "Sem localização agora" })).toBeOnTheScreen();
    expect(
      screen.getByText(
        "Não conseguimos saber onde você está. Vá para um lugar aberto e tente de novo.",
      ),
    ).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(clearProblem).toHaveBeenCalledTimes(1);
  });

  it("no_permission explains the settings, Abrir ajustes opens them and Voltar exists", async () => {
    const clearProblem = jest.fn();
    await renderCamera(makeFlow({ problem: "no_permission", clearProblem }));

    expect(screen.getByRole("header", { name: "Sem acesso à câmera" })).toBeOnTheScreen();
    expect(
      screen.getByText("Para enviar o canhoto, permita o uso da câmera nos ajustes do celular."),
    ).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", { name: "Abrir ajustes" }));
    expect(openSettings).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Voltar" })).toBeOnTheScreen();
  });

  it("refused explains the rejection and offers Fotografar de novo", async () => {
    const openCamera = jest.fn(async () => {});
    await renderCamera(makeFlow({ problem: "refused", openCamera }));

    expect(screen.getByRole("header", { name: "Foto não aceita" })).toBeOnTheScreen();
    expect(screen.getByText("A foto não foi aceita. Tire outra.")).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", { name: "Fotografar de novo" }));
    expect(openCamera).toHaveBeenCalledTimes(1);
  });

  it("failed capture shows the failure text together with Fotografar canhoto", async () => {
    await renderCamera(makeFlow({ problem: "failed" }));

    expect(
      screen.getByText("Não foi possível tirar a foto neste celular. Tente de novo."),
    ).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Fotografar canhoto" })).toBeOnTheScreen();
  });

  it("queued shows the photo time in local HH:MM and Enviar agora sends it", async () => {
    const takenAt = new Date(2026, 11, 18, 14, 5).toISOString();
    const send = jest.fn(async () => {});
    await renderCamera(makeFlow({ queuedAt: takenAt, send }));

    expect(screen.getByRole("header", { name: "Canhoto salvo no celular" })).toBeOnTheScreen();
    expect(
      screen.getByText("Ele é enviado quando houver internet, e vale o horário da foto: 14:05."),
    ).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", { name: "Enviar agora" }));
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("queued still shows the photo and the warning when the send kept it queued", async () => {
    const takenAt = new Date(2026, 11, 18, 14, 5).toISOString();
    await renderCamera(makeFlow({ queuedAt: takenAt, stillQueued: true }));

    expect(screen.getByText("Ainda sem internet. O canhoto continua salvo.")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Enviar agora" })).toBeOnTheScreen();
  });
});

const LOAD_ID = "1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d";
const LOAD: DriverLoad = {
  id: LOAD_ID,
  status: "tracking",
  name: null,
  pickup: { address: "Avenida Paulista, 1000", lat: -23.5, lng: -46.6 },
  dropoff: { address: "Porto de Santos", lat: -23.9, lng: -46.3 },
  rewardCents: 700,
  addressChanges: [],
  trackingEndsAt: "2099-12-23T12:00:00.000Z",
};

const NEAR_POSITION = {
  lat: -23.89,
  lng: -46.3,
  isMocked: false,
  timestamp: 1_767_609_600_000,
  isLastKnown: false,
};
const FAR_POSITION = {
  lat: -23.93,
  lng: -46.3,
  isMocked: false,
  timestamp: 1_767_609_600_000,
  isLastKnown: false,
};

function ReceiptHarness({ load, onSent }: { load: DriverLoad; onSent(): void }) {
  const flow = useReceipt(load, onSent);
  return <ReceiptCamera flow={flow} />;
}

async function renderHarness(load: DriverLoad) {
  const { store } = createTestStore({ session: DRIVER_SESSION });
  await store.hydrate();
  const onSent = jest.fn();
  await render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <AuthProvider store={store}>
        <ReceiptHarness load={load} onSent={onSent} />
      </AuthProvider>
    </SafeAreaProvider>,
  );
  return { onSent };
}

async function settle(): Promise<void> {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });
}

describe("AC-05.8 — useReceipt distance check and queued photo time", () => {
  it("does not queue a photo taken more than 2 km from the dropoff", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2026, 11, 18, 14, 5, 0));
    mockCurrentPosition.mockResolvedValue(FAR_POSITION);
    const { onSent } = await renderHarness(LOAD);

    await fireEvent.press(screen.getByRole("button", { name: "Fotografar canhoto" }));
    await settle();
    expect(screen.getByText("Enquadre o canhoto inteiro")).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", { name: "Tirar foto e enviar" }));
    await settle();
    await settle();

    expect(screen.getByText("Você está longe do destino")).toBeOnTheScreen();
    expect(mockSetReceipt).not.toHaveBeenCalled();
    expect(mockUploadPending).not.toHaveBeenCalled();
    expect(onSent).not.toHaveBeenCalled();
  });

  it("queues the receipt within 2 km with takenAt equal to the photo time", async () => {
    jest.useFakeTimers();
    const photoTime = new Date(2026, 11, 18, 14, 5, 0);
    jest.setSystemTime(photoTime);
    mockCurrentPosition.mockResolvedValue(NEAR_POSITION);
    const { onSent } = await renderHarness(LOAD);

    await fireEvent.press(screen.getByRole("button", { name: "Fotografar canhoto" }));
    await settle();
    expect(screen.getByText("Enquadre o canhoto inteiro")).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", { name: "Tirar foto e enviar" }));
    await settle();
    await settle();

    const takenAt = photoTime.toISOString();
    expect(mockFileDelete).toHaveBeenCalledWith("file:///cache/photo.jpg");
    expect(mockSetReceipt).toHaveBeenCalledTimes(1);
    expect(mockSetReceipt).toHaveBeenCalledWith(LOAD_ID, {
      lat: NEAR_POSITION.lat,
      lng: NEAR_POSITION.lng,
      isMocked: NEAR_POSITION.isMocked,
      takenAt,
      photoBase64: "/9j/",
    });
    expect(
      screen.getByText("Ele é enviado quando houver internet, e vale o horário da foto: 14:05."),
    ).toBeOnTheScreen();
    expect(mockUploadPending).toHaveBeenCalledTimes(1);
    expect(onSent).not.toHaveBeenCalled();
  });

  it("shows the gps problem when the position cannot be read at photo time", async () => {
    jest.useFakeTimers();
    mockCurrentPosition.mockRejectedValueOnce(new Error("no location"));
    const { onSent } = await renderHarness(LOAD);

    await fireEvent.press(screen.getByRole("button", { name: "Fotografar canhoto" }));
    await settle();
    await fireEvent.press(screen.getByRole("button", { name: "Tirar foto e enviar" }));
    await settle();
    await settle();

    expect(screen.getByRole("header", { name: "Sem localização agora" })).toBeOnTheScreen();
    expect(
      screen.getByText(
        "Não conseguimos saber onde você está. Vá para um lugar aberto e tente de novo.",
      ),
    ).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeOnTheScreen();
    expect(mockFileDelete).toHaveBeenCalledWith("file:///cache/photo.jpg");
    expect(mockSetReceipt).not.toHaveBeenCalled();
    expect(mockUploadPending).not.toHaveBeenCalled();
    expect(onSent).not.toHaveBeenCalled();
  });

  it("Enviar agora says the photo is still queued when it could not be sent", async () => {
    jest.useFakeTimers();
    mockStoredReceipt = {
      lat: NEAR_POSITION.lat,
      lng: NEAR_POSITION.lng,
      isMocked: NEAR_POSITION.isMocked,
      takenAt: new Date(2026, 11, 18, 14, 5, 0).toISOString(),
      photoBase64: "/9j/",
    };
    mockUploadPending.mockResolvedValueOnce("kept");
    await renderHarness(LOAD);
    await settle();

    expect(screen.getByRole("header", { name: "Canhoto salvo no celular" })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Enviar agora" }));
    await settle();
    await settle();

    expect(screen.getByText("Ainda sem internet. O canhoto continua salvo.")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Enviar agora" })).toBeOnTheScreen();
  });

  it("AC-23.2 disables Cancelar once the photo is stored", async () => {
    await renderCamera(makeFlow({ cameraOpen: true, stored: true }));

    expect(screen.getByRole("button", { name: "Cancelar" })).toBeDisabled();
  });

  it("AC-23.2 deletes the cached photo when Cancelar is pressed during capture", async () => {
    jest.useFakeTimers();
    let resolvePicture: (value: unknown) => void = () => {};
    mockTakePictureAsync.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePicture = resolve;
        }),
    );
    await renderHarness(LOAD);

    await fireEvent.press(screen.getByRole("button", { name: "Fotografar canhoto" }));
    await settle();
    await fireEvent.press(screen.getByRole("button", { name: "Tirar foto e enviar" }));
    await fireEvent.press(screen.getByRole("button", { name: "Cancelar" }));
    await settle();
    resolvePicture({ base64: "/9j/", uri: "file:///cache/photo.jpg" });
    await settle();
    await settle();

    expect(mockFileDelete).toHaveBeenCalledWith("file:///cache/photo.jpg");
    expect(mockSetReceipt).not.toHaveBeenCalled();
    expect(mockUploadPending).not.toHaveBeenCalled();
  });

  it("AC-23.3 shows a save problem instead of a refused photo when the receipt is not stored", async () => {
    jest.useFakeTimers();
    mockSetReceipt.mockResolvedValueOnce(false);
    const { onSent } = await renderHarness(LOAD);

    await fireEvent.press(screen.getByRole("button", { name: "Fotografar canhoto" }));
    await settle();
    await fireEvent.press(screen.getByRole("button", { name: "Tirar foto e enviar" }));
    await settle();
    await settle();

    expect(screen.getByRole("header", { name: "Foto não guardada" })).toBeOnTheScreen();
    expect(
      screen.getByText(
        "Não deu para guardar a foto neste celular. Abra a viagem com internet e tente de novo.",
      ),
    ).toBeOnTheScreen();
    expect(screen.queryByText("A foto não foi aceita. Tire outra.")).toBeNull();
    expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeOnTheScreen();
    expect(mockUploadPending).not.toHaveBeenCalled();
    expect(onSent).not.toHaveBeenCalled();
  });
});
