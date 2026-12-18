import {
  type CreateLoadRequest,
  type DriverActiveLoad,
  type DriverLoadPreview,
  driverActiveLoadSchema,
  driverLoadPreviewSchema,
  type Load,
  type LoadList,
  type LoadQuote,
  type LoadReceipt,
  type LoadTracking,
  loadListSchema,
  loadLiveSchema,
  loadQuoteSchema,
  loadReceiptSchema,
  loadSchema,
  type PlaceReverseResponse,
  type PlaceSearchResponse,
  placeReverseResponseSchema,
  placeSearchResponseSchema,
  type ReceiptRequest,
  type SendPointsResponse,
  type StartTrackingRequest,
  type TrackingPoint,
} from "@rastreio/shared";
import type { ApiClient, ApiResult, RequestScope, ResponseSchema } from "./client";

// The load routes of both roles, all in the account scope.

const inScope = (scope: RequestScope) => ({ auth: { token: scope.token }, signal: scope.signal });

export function searchPlaces(
  api: ApiClient,
  scope: RequestScope,
  query: string,
): Promise<ApiResult<PlaceSearchResponse>> {
  return api.request({
    method: "GET",
    path: `/places/search?q=${encodeURIComponent(query)}`,
    response: placeSearchResponseSchema,
    ...inScope(scope),
  });
}

export function reversePlace(
  api: ApiClient,
  scope: RequestScope,
  position: { lat: number; lng: number },
): Promise<ApiResult<PlaceReverseResponse>> {
  return api.request({
    method: "GET",
    path: `/places/reverse?lat=${position.lat}&lng=${position.lng}`,
    response: placeReverseResponseSchema,
    ...inScope(scope),
  });
}

export function getQuote(api: ApiClient, scope: RequestScope): Promise<ApiResult<LoadQuote>> {
  return api.request({
    method: "GET",
    path: "/loads/quote",
    response: loadQuoteSchema,
    ...inScope(scope),
  });
}

export function createLoad(
  api: ApiClient,
  scope: RequestScope,
  body: CreateLoadRequest,
): Promise<ApiResult<Load>> {
  return api.request({
    method: "POST",
    path: "/loads",
    body,
    response: loadSchema,
    ...inScope(scope),
  });
}

export function listLoads(api: ApiClient, scope: RequestScope): Promise<ApiResult<LoadList>> {
  return api.request({
    method: "GET",
    path: "/loads",
    response: loadListSchema,
    ...inScope(scope),
  });
}

export function getLoad(api: ApiClient, scope: RequestScope, id: string): Promise<ApiResult<Load>> {
  return api.request({
    method: "GET",
    path: `/loads/${encodeURIComponent(id)}`,
    response: loadSchema,
    ...inScope(scope),
  });
}

/** The delivery receipt of the shipper's own load. */
export function getReceipt(
  api: ApiClient,
  scope: RequestScope,
  id: string,
): Promise<ApiResult<LoadReceipt>> {
  return api.request({
    method: "GET",
    path: `/loads/${encodeURIComponent(id)}/receipt`,
    response: loadReceiptSchema,
    timeoutMs: 120_000,
    ...inScope(scope),
  });
}

/** Local development only: the route exists with the simulated Pix provider. */
export function simulatePayment(
  api: ApiClient,
  scope: RequestScope,
  id: string,
): Promise<ApiResult<undefined>> {
  return api.request({
    method: "POST",
    path: `/dev/pix/loads/${encodeURIComponent(id)}/pay`,
    response: null,
    ...inScope(scope),
  });
}

export function cancelLoad(
  api: ApiClient,
  scope: RequestScope,
  id: string,
): Promise<ApiResult<Load>> {
  return api.request({
    method: "POST",
    path: `/loads/${encodeURIComponent(id)}/cancel`,
    response: loadSchema,
    ...inScope(scope),
  });
}

export function getDriverLoad(
  api: ApiClient,
  scope: RequestScope,
): Promise<ApiResult<DriverActiveLoad>> {
  return api.request({
    method: "GET",
    path: "/driver/load",
    response: driverActiveLoadSchema,
    ...inScope(scope),
  });
}

export function linkLoad(
  api: ApiClient,
  scope: RequestScope,
  code: string,
): Promise<ApiResult<DriverActiveLoad>> {
  return api.request({
    method: "POST",
    path: "/driver/load",
    body: { code },
    response: driverActiveLoadSchema,
    ...inScope(scope),
  });
}

/** What the code offers before linking it (rule 5.3). */
export function previewLoad(
  api: ApiClient,
  scope: RequestScope,
  code: string,
): Promise<ApiResult<DriverLoadPreview>> {
  return api.request({
    method: "POST",
    path: "/driver/load/preview",
    body: { code },
    response: driverLoadPreviewSchema,
    ...inScope(scope),
  });
}

// The tracking contracts of the shared package are types only: checked here.
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const sendPointsResponse: ResponseSchema<SendPointsResponse> = {
  safeParse: (input) =>
    isObject(input) && typeof input.accepted === "number" && typeof input.ignored === "number"
      ? {
          success: true,
          data: {
            accepted: input.accepted,
            ignored: input.ignored,
            ...(typeof input.shipperClosedAt === "string" && {
              shipperClosedAt: input.shipperClosedAt,
            }),
          },
        }
      : { success: false },
};

const isPosition = (value: unknown): value is LoadTracking["points"][number] =>
  isObject(value) &&
  typeof value.recordedAt === "string" &&
  typeof value.lat === "number" &&
  typeof value.lng === "number";

/** Hand-written for the points array, which can be long; the live numbers go through their schema. */
const loadTracking: ResponseSchema<LoadTracking> = {
  safeParse: (input) => {
    if (
      !isObject(input) ||
      typeof input.startedAt !== "string" ||
      !Array.isArray(input.points) ||
      !input.points.every(isPosition)
    ) {
      return { success: false };
    }
    const live = loadLiveSchema.safeParse(input);
    return live.success
      ? { success: true, data: { ...live.data, startedAt: input.startedAt, points: input.points } }
      : { success: false };
  },
};

export function startTracking(
  api: ApiClient,
  scope: RequestScope,
  id: string,
  body: StartTrackingRequest,
): Promise<ApiResult<DriverActiveLoad>> {
  return api.request({
    method: "POST",
    path: `/driver/loads/${encodeURIComponent(id)}/tracking`,
    body,
    response: driverActiveLoadSchema,
    ...inScope(scope),
  });
}

export function sendPoints(
  api: ApiClient,
  scope: RequestScope,
  id: string,
  points: TrackingPoint[],
): Promise<ApiResult<SendPointsResponse>> {
  return api.request({
    method: "POST",
    path: `/driver/loads/${encodeURIComponent(id)}/points`,
    body: { points },
    response: sendPointsResponse,
    ...inScope(scope),
  });
}

export function getLoadTracking(
  api: ApiClient,
  scope: RequestScope,
  id: string,
): Promise<ApiResult<LoadTracking>> {
  return api.request({
    method: "GET",
    path: `/loads/${encodeURIComponent(id)}/tracking`,
    response: loadTracking,
    ...inScope(scope),
  });
}

/** Releases the linked driver (rule 5.6). */
export function releaseDriver(
  api: ApiClient,
  scope: RequestScope,
  id: string,
): Promise<ApiResult<Load>> {
  return api.request({
    method: "POST",
    path: `/loads/${encodeURIComponent(id)}/release-driver`,
    response: loadSchema,
    ...inScope(scope),
  });
}

/** The driver gives up a load not tracked yet (rule 5.6). */
export function withdrawFromLoad(
  api: ApiClient,
  scope: RequestScope,
  id: string,
): Promise<ApiResult<DriverActiveLoad>> {
  return api.request({
    method: "POST",
    path: `/driver/loads/${encodeURIComponent(id)}/withdraw`,
    response: driverActiveLoadSchema,
    ...inScope(scope),
  });
}

/** Ends a tracked trip now as an unproven delivery (rule 5.7, decision 0053). */
export function interruptTrip(
  api: ApiClient,
  scope: RequestScope,
  id: string,
): Promise<ApiResult<DriverActiveLoad>> {
  return api.request({
    method: "POST",
    path: `/driver/loads/${encodeURIComponent(id)}/interrupt`,
    response: driverActiveLoadSchema,
    ...inScope(scope),
  });
}

/** Closes the load (section 6.4). */
export function sendReceipt(
  api: ApiClient,
  scope: RequestScope,
  id: string,
  body: ReceiptRequest,
): Promise<ApiResult<DriverActiveLoad>> {
  return api.request({
    method: "POST",
    path: `/driver/loads/${encodeURIComponent(id)}/receipt`,
    body,
    response: driverActiveLoadSchema,
    timeoutMs: 120_000,
    ...inScope(scope),
  });
}

/** The shipper confirms the delivery. */
export function closeLoad(
  api: ApiClient,
  scope: RequestScope,
  id: string,
): Promise<ApiResult<Load>> {
  return api.request({
    method: "POST",
    path: `/loads/${encodeURIComponent(id)}/close`,
    response: loadSchema,
    ...inScope(scope),
  });
}

/** Nothing else is left on the phone for a load the shipper closed: it can be judged. */
export function confirmSync(
  api: ApiClient,
  scope: RequestScope,
  id: string,
): Promise<ApiResult<DriverActiveLoad>> {
  return api.request({
    method: "POST",
    path: `/driver/loads/${encodeURIComponent(id)}/sync-complete`,
    response: driverActiveLoadSchema,
    ...inScope(scope),
  });
}
