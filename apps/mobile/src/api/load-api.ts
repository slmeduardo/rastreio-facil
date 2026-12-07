import {
  type CreateLoadRequest,
  type DriverActiveLoad,
  driverActiveLoadSchema,
  type Load,
  type LoadList,
  type LoadQuote,
  loadListSchema,
  loadQuoteSchema,
  loadSchema,
  type PlaceSearchResponse,
  placeSearchResponseSchema,
} from "@rastreio/shared";
import type { ApiClient, ApiResult, RequestScope } from "./client";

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
