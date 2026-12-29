import {
  type AuthUser,
  apiErrorSchema,
  type DriverActiveLoad,
  type DriverLoad,
  type DriverLoadPreview,
  type DriverLoadResult,
  type Wallet,
  type WalletEntry,
} from "@rastreio/shared";
import type { CameraView } from "expo-camera";
import { createRef } from "react";
import type { ApiClient, ApiResult, ResponseSchema } from "@/api/client";
import type { AccountScope, AuthState, SessionStore } from "@/features/auth/session-store";
import type { ReceiptCameraProps } from "@/features/driver/receipt-camera";

type ReceiptFlow = ReceiptCameraProps["flow"];

// Synthetic data for the dev-only driver gallery. No real people, accounts or addresses.

export const GALLERY_USER: AuthUser = {
  id: "8d2f4a6c-1b3e-4d5f-9a7b-2c4e6f8a0b1d",
  name: "Marcos",
  email: "motorista@exemplo.com",
  role: "driver",
  emailVerified: true,
  notifyByEmail: true,
};

export const GALLERY_CODE = "K7PM4QXR9TWD";

const PICKUP = {
  address: "Rua das Palmeiras, 120 — Campinas, SP",
  lat: -22.9068,
  lng: -47.0616,
};
const DROPOFF = {
  address: "Avenida dos Ipês, 450 — Jundiaí, SP",
  lat: -23.1857,
  lng: -46.8978,
};

const LOAD_ID = "7a3c9e1f-2b4d-4c6e-9f8a-1b2c3d4e5f60";
const RESULT_LOAD_ID = "4c1e2f3a-5b6d-4e7f-8a9b-0c1d2e3f4a5b";

export const GALLERY_LINKED_LOAD: DriverLoad = {
  id: LOAD_ID,
  status: "linked",
  name: null,
  pickup: PICKUP,
  dropoff: DROPOFF,
  rewardCents: 700,
  addressChanges: [],
  trackingEndsAt: null,
};

export const GALLERY_TRACKING_LOAD: DriverLoad = {
  ...GALLERY_LINKED_LOAD,
  status: "tracking",
  trackingEndsAt: "2099-12-23T12:00:00.000Z",
};

export const GALLERY_PREVIEW: DriverLoadPreview = {
  pickup: PICKUP,
  dropoff: DROPOFF,
  distanceMeters: 42_300,
  rewardCents: 700,
  name: null,
};

const RESULT_BASE = {
  loadId: RESULT_LOAD_ID,
  endedAt: "2026-12-18T19:30:00.000Z",
  dropoffAddress: DROPOFF.address,
};

export const GALLERY_RESULTS: readonly DriverLoadResult[] = [
  {
    ...RESULT_BASE,
    outcome: "completed",
    closedBy: "receipt",
    rewardCents: 700,
    availableAt: "2099-12-25T12:00:00.000Z",
  },
  {
    ...RESULT_BASE,
    outcome: "completed",
    closedBy: "shipper",
    rewardCents: 700,
    availableAt: "2099-12-25T12:00:00.000Z",
  },
  { ...RESULT_BASE, outcome: "interrupted", rewardCents: 0 },
  { ...RESULT_BASE, outcome: "unproven_delivery", rewardCents: 0 },
  { ...RESULT_BASE, outcome: "released", rewardCents: 0 },
  { ...RESULT_BASE, outcome: "cancelled", rewardCents: 0 },
  { ...RESULT_BASE, outcome: "low_coverage", rewardCents: 0 },
];

export const GALLERY_EMPTY: DriverActiveLoad = { load: null };
export const GALLERY_RESULT_COMPLETED: DriverActiveLoad = {
  load: null,
  lastResult: GALLERY_RESULTS[0] as DriverLoadResult,
};
export const GALLERY_RESULT_INTERRUPTED: DriverActiveLoad = {
  load: null,
  lastResult: GALLERY_RESULTS[2] as DriverLoadResult,
};

const HISTORY: WalletEntry[] = [
  {
    id: "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
    kind: "reward",
    amountCents: 700,
    createdAt: "2026-12-10T17:00:00.000Z",
    availableAt: "2026-12-17T17:00:00.000Z",
    heldUntil: null,
    withdrawal: null,
  },
  {
    id: "b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e",
    kind: "withdrawal",
    amountCents: -700,
    createdAt: "2026-12-11T12:30:00.000Z",
    availableAt: "2026-12-11T12:30:00.000Z",
    heldUntil: null,
    withdrawal: { status: "paid", feeCents: 15 },
  },
  {
    id: "c3d4e5f6-a7b8-4c9d-8e0f-2a3b4c5d6e7f",
    kind: "reward",
    amountCents: 700,
    createdAt: "2026-12-16T19:20:00.000Z",
    availableAt: "2099-12-23T12:00:00.000Z",
    heldUntil: null,
    withdrawal: null,
  },
];

const HELD_HISTORY: WalletEntry[] = [
  HISTORY[0] as WalletEntry,
  {
    id: "d4e5f6a7-b8c9-4d0e-9f1a-2b3c4d5e6f7a",
    kind: "reward",
    amountCents: 700,
    createdAt: "2026-12-16T19:20:00.000Z",
    availableAt: "2099-12-23T12:00:00.000Z",
    heldUntil: "2099-12-23T12:00:00.000Z",
    withdrawal: null,
  },
];

export const GALLERY_WALLET: Wallet = {
  availableCents: 700,
  pendingCents: 700,
  expectedCents: 0,
  emailVerified: true,
  payout: {
    cpf: "•••.•••.123-45",
    pixKeyType: "email",
    pixKey: "motorista@exemplo.com",
  },
  blockedUntil: null,
  feeCents: 0,
  history: HISTORY,
};

/** A wallet with a reward under review (`heldUntil`): "Em análise até …". */
export const GALLERY_HELD_WALLET: Wallet = {
  ...GALLERY_WALLET,
  pendingCents: 700,
  history: HELD_HISTORY,
};

type GalleryReply = { ok: true; data: unknown } | { ok: false; status: number; body: unknown };

type GalleryRequest = {
  method: string;
  path: string;
  response: ResponseSchema<unknown> | null;
};

function createGalleryApi(handler: (method: string, path: string) => GalleryReply): ApiClient {
  async function request(req: GalleryRequest): Promise<ApiResult<unknown>> {
    const reply = handler(req.method, req.path);
    if (!reply.ok) {
      const parsed = apiErrorSchema.safeParse(reply.body);
      return {
        ok: false,
        error: {
          kind: "api",
          status: reply.status,
          error: parsed.success ? parsed.data : { code: "internal_error" },
          retryAfterSeconds: null,
        },
      };
    }
    if (req.response === null) {
      return { ok: true, data: undefined };
    }
    const parsed = req.response.safeParse(reply.data);
    return parsed.success
      ? { ok: true, data: parsed.data }
      : { ok: false, error: { kind: "unexpected", status: 200 } };
  }
  return { request: request as unknown as ApiClient["request"] };
}

function createDriverApi(load: DriverActiveLoad, wallet: Wallet = GALLERY_WALLET): ApiClient {
  return createGalleryApi((method, path) => {
    if (method === "GET" && path === "/driver/load") {
      return { ok: true, data: load };
    }
    if (method === "GET" && path === "/driver/wallet") {
      return { ok: true, data: wallet };
    }
    if (method === "POST" && path === "/driver/load/preview") {
      return { ok: false, status: 404, body: { code: "invalid_code" } };
    }
    return { ok: false, status: 404, body: { code: "not_found" } };
  });
}

export const GALLERY_API_EMPTY = createDriverApi(GALLERY_EMPTY);
export const GALLERY_API_RESULT_COMPLETED = createDriverApi(GALLERY_RESULT_COMPLETED);
export const GALLERY_API_RESULT_INTERRUPTED = createDriverApi(GALLERY_RESULT_INTERRUPTED);
export const GALLERY_API_WALLET: ApiClient = createGalleryApi((method, path) => {
  if (method === "GET" && path === "/driver/wallet") {
    return { ok: true, data: GALLERY_WALLET };
  }
  return { ok: false, status: 404, body: { code: "not_found" } };
});

/** The same API with a held reward, for the review gallery frame. */
export const GALLERY_API_HELD_WALLET: ApiClient = createGalleryApi((method, path) => {
  if (method === "GET" && path === "/driver/wallet") {
    return { ok: true, data: GALLERY_HELD_WALLET };
  }
  return { ok: false, status: 404, body: { code: "not_found" } };
});

/** A signed-in driver session whose API answers with the synthetic gallery data. */
export function createGalleryStore(api: ApiClient): SessionStore {
  const token = "G".repeat(43);
  const controller = new AbortController();
  const scope: AccountScope = {
    token,
    signal: controller.signal,
    userId: GALLERY_USER.id,
  };
  const state: AuthState = { status: "signedIn", user: GALLERY_USER };
  return {
    getState: () => state,
    subscribe: () => () => {},
    hydrate: async () => {},
    signIn: async () => ({ ok: false }),
    logout: async () => ({ ok: false, failed: ["session"] }),
    endSession: async () => {},
    endDeletedAccount: async () => {},
    refreshUser: async () => {},
    replaceUser: async () => {},
    requestRefresh: () => {},
    getToken: () => token,
    accountScope: () => scope,
    api,
    dispose: () => {},
  };
}

const noopAsync = async (): Promise<void> => {};

/** A receipt flow with no camera or device calls, for the receipt states in the gallery. */
export function galleryReceiptFlow(overrides: Partial<ReceiptFlow> = {}): ReceiptFlow {
  return {
    cameraRef: createRef<CameraView>(),
    cameraOpen: false,
    queuedAt: null,
    stored: false,
    busy: false,
    opening: false,
    problem: null,
    refusal: null,
    stillQueued: false,
    openCamera: noopAsync,
    closeCamera: () => {},
    takePhoto: noopAsync,
    send: noopAsync,
    refreshStored: noopAsync,
    clearProblem: () => {},
    ...overrides,
  };
}

export const GALLERY_TRIP_FAR_POSITION = {
  lat: DROPOFF.lat + 0.25,
  lng: DROPOFF.lng,
  at: "2026-12-18T19:28:00.000Z",
  isLastKnown: false,
};

export const GALLERY_TRIP_NEAR_POSITION = {
  lat: DROPOFF.lat + 0.003,
  lng: DROPOFF.lng,
  at: "2026-12-18T19:31:00.000Z",
  isLastKnown: false,
};

export { DROPOFF as GALLERY_DROPOFF };
